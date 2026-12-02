'use client'

import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { Box, getContrastRatio } from '@mui/material'
import { green, red, yellow } from '@mui/material/colors'

import messages from '@/admin/messages/en.json'

const colors = { local: green[400], dev: yellow[700], prod: red[400] }
export type DeploymentEnvironment = keyof typeof colors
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

function environmentStyle(environment: DeploymentEnvironment) {
  const bgcolor = colors[environment]
  return {
    bgcolor,
    color: getContrastRatio(bgcolor, '#000') >= 4.5 ? '#000' : '#fff',
    typography: 'body2',
    fontWeight: 700,
  }
}

export function EnvironmentBadge({ environment }: { environment: DeploymentEnvironment }) {
  return (
    <Box
      component="aside"
      aria-label={messages.deploymentEnvironment}
      sx={{ ...environmentStyle(environment), textAlign: 'center', px: 1.5, py: 0.75 }}
    >
      {messages.environmentLabels[environment].toUpperCase()}
    </Box>
  )
}

export function EnvironmentIndicator({ environment }: { environment: DeploymentEnvironment }) {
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
    event.currentTarget.dataset.dragging = 'true'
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
    delete event.currentTarget.dataset.dragging
    try {
      sessionStorage.setItem(positionKey, JSON.stringify(position.current))
    } catch {
      // Keep the in-memory position for the lifetime of this layout.
    }
  }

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
        display: { md: 'none' },
        left: 'var(--viewport-left, 0px)',
        top: 'var(--viewport-top, 0px)',
        width: 'var(--viewport-width, 100%)',
        height: 'var(--viewport-height, 100dvh)',
      })}
    >
      <Box
        ref={bounds}
        sx={{
          position: 'absolute',
          top: 'max(8px, env(safe-area-inset-top))',
          bottom: 'max(8px, env(safe-area-inset-bottom))',
          left: 'max(8px, env(safe-area-inset-left))',
          right: 'max(8px, env(safe-area-inset-right))',
        }}
      >
        <Box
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
            left: 'var(--indicator-x, 100%)',
            top: 'var(--indicator-y, 0%)',
            transform:
              'translate(calc(0% - var(--indicator-x, 100%)), calc(0% - var(--indicator-y, 0%)))',
            width: 'max-content',
            aspectRatio: 1,
            boxSizing: 'border-box',
            px: 1.5,
            py: 1,
            borderRadius: '50%',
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
            ...environmentStyle(environment),
            boxShadow: 1,
            transition: theme.transitions.create('box-shadow', {
              duration: theme.transitions.duration.short,
            }),
            userSelect: 'none',
            touchAction: 'none',
            pointerEvents: 'auto',
            cursor: 'grab',
            '&[data-dragging]': { cursor: 'grabbing', boxShadow: 4 },
          })}
        >
          <Box component="span" sx={{ gridArea: '1 / 1', pointerEvents: 'none' }}>
            {messages.environmentLabels[environment].toUpperCase()}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
