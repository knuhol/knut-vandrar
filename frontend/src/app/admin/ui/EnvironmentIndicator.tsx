'use client'

import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { Box, getContrastRatio, Typography } from '@mui/material'
import { green, red, yellow } from '@mui/material/colors'

import messages from '@/admin/messages/en.json'

const colors = { local: green[500], dev: yellow[500], prod: red[500] }
const positionKey = 'admin.environmentIndicator.position'
type Point = { x: number; y: number }

function fraction(value: number) {
  return Math.min(1, Math.max(0, value))
}

export function resetEnvironmentPosition() {
  try {
    sessionStorage.removeItem(positionKey)
  } catch {
    // The marker still works when browser storage is disabled.
  }
}

export function EnvironmentIndicator({
  environment,
  desktopWidth,
}: {
  environment: keyof typeof colors
  desktopWidth: 'sidebar' | 'full'
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const bounds = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLElement>(null)
  const grip = useRef<(Point & { id: number }) | null>(null)
  const position = useRef<Point>({ x: 1, y: 0 })

  function place(point: Point) {
    position.current = point
    marker.current?.style.setProperty('--indicator-x', `${String(point.x * 100)}%`)
    marker.current?.style.setProperty('--indicator-y', `${String(point.y * 100)}%`)
  }

  useLayoutEffect(() => {
    // Keep the server-rendered marker visible before promoting it above portal overlays.
    const layer = viewport.current
    if (layer && typeof layer.showPopover === 'function') {
      layer.popover = 'manual'
      layer.showPopover()
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(positionKey) || 'null') as Point | null
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        place({ x: fraction(saved.x), y: fraction(saved.y) })
      }
    } catch {
      // The default position is available before hydration and without storage.
    }
    const visual = window.visualViewport
    if (!visual) {
      return
    }
    const update = () => {
      const style = viewport.current?.style
      style?.setProperty('--viewport-left', `${String(visual.offsetLeft)}px`)
      style?.setProperty('--viewport-top', `${String(visual.offsetTop)}px`)
      style?.setProperty('--viewport-width', `${String(visual.width)}px`)
      style?.setProperty('--viewport-height', `${String(visual.height)}px`)
    }
    update()
    visual.addEventListener('resize', update)
    visual.addEventListener('scroll', update)
    return () => {
      visual.removeEventListener('resize', update)
      visual.removeEventListener('scroll', update)
    }
  }, [])

  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) {
      return
    }
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    grip.current = {
      id: event.pointerId,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent<HTMLElement>) {
    const drag = grip.current
    const area = bounds.current?.getBoundingClientRect()
    if (!drag || drag.id !== event.pointerId || !area) {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    place({
      x: fraction((event.clientX - drag.x - area.left) / Math.max(1, area.width - rect.width)),
      y: fraction((event.clientY - drag.y - area.top) / Math.max(1, area.height - rect.height)),
    })
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (grip.current?.id !== event.pointerId) {
      return
    }
    grip.current = null
    try {
      sessionStorage.setItem(positionKey, JSON.stringify(position.current))
    } catch {
      // Keep the in-memory position for the lifetime of this layout.
    }
  }

  const background = colors[environment]
  return (
    <Box
      ref={viewport}
      sx={(theme) => ({
        position: 'fixed',
        m: 0,
        p: 0,
        border: 0,
        bgcolor: 'transparent',
        overflow: 'visible',
        right: 'auto',
        bottom: 'auto',
        '&::backdrop': { pointerEvents: 'none', background: 'transparent' },
        zIndex: theme.zIndex.tooltip + 1,
        pointerEvents: 'none',
        left: { xs: 'var(--viewport-left, 0px)', md: 0 },
        top: { xs: 'var(--viewport-top, 0px)', md: 0 },
        width: {
          xs: 'var(--viewport-width, 100%)',
          md: desktopWidth === 'full' ? '100%' : 'var(--admin-desktop-sidebar-width)',
        },
        height: { xs: 'var(--viewport-height, 100dvh)', md: 'var(--admin-environment-slot)' },
      })}
    >
      <Box
        ref={bounds}
        sx={{
          position: 'absolute',
          top: { xs: 'max(8px, env(safe-area-inset-top))', md: 0 },
          bottom: { xs: 'max(8px, env(safe-area-inset-bottom))', md: 0 },
          left: { xs: 'max(8px, env(safe-area-inset-left))', md: 0 },
          right: { xs: 'max(8px, env(safe-area-inset-right))', md: 0 },
        }}
      >
        <Typography
          ref={marker}
          data-labels={Object.values(messages.environmentLabels).join('\n').toUpperCase()}
          component="aside"
          aria-label={messages.deploymentEnvironment}
          onPointerDown={start}
          onPointerMove={move}
          onLostPointerCapture={finish}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          sx={(theme) => ({
            position: 'absolute',
            left: { xs: 'var(--indicator-x, 100%)', md: 0 },
            top: { xs: 'var(--indicator-y, 0%)', md: '50%' },
            transform: {
              xs: 'translate(calc(0% - var(--indicator-x, 100%)), calc(0% - var(--indicator-y, 0%)))',
              md: 'translateY(-50%)',
            },
            width: { xs: 'max-content', md: '100%' },
            aspectRatio: { xs: '1', md: 'auto' },
            boxSizing: 'border-box',
            height: { xs: 'auto', md: '100%' },
            px: { xs: 1.5, md: 2 },
            py: 1,
            borderRadius: { xs: '50%', md: 0 },
            '&::before': {
              content: 'attr(data-labels)',
              gridArea: '1 / 1',
              whiteSpace: 'pre',
              height: 0,
              overflow: 'hidden',
              visibility: 'hidden',
            },
            display: 'grid',
            placeItems: 'center',
            bgcolor: background,
            color:
              getContrastRatio(background, theme.palette.common.black) >= 4.5
                ? theme.palette.common.black
                : theme.palette.common.white,
            fontWeight: 'bold',
            fontSize: theme.typography.body2.fontSize,
            boxShadow: 2,
            userSelect: 'none',
            touchAction: 'none',
            pointerEvents: { xs: 'auto', md: 'none' },
            cursor: { xs: 'grab', md: 'default' },
            '&:active': { cursor: 'grabbing' },
          })}
        >
          <Box component="span" sx={{ gridArea: '1 / 1', pointerEvents: 'none' }}>
            {messages.environmentLabels[environment].toUpperCase()}
          </Box>
        </Typography>
      </Box>
    </Box>
  )
}
