'use client'

import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { Box } from '@mui/material'
import styles from './EnvironmentIndicator.module.scss'
import type { adminColors } from '@/admin/palette'

import messages from '@/admin/messages/en.json'

export type DeploymentEnvironment = keyof typeof adminColors.environment
const POSITION_KEY = 'admin.environmentIndicator.position'
type Point = { x: number; y: number }

function fraction(value: number) {
  return Math.min(1, Math.max(0, value))
}

export function resetEnvironmentPosition() {
  try {
    sessionStorage.removeItem(POSITION_KEY)
  } catch {
    // The marker still works when browser storage is disabled.
  }
}

export function EnvironmentBadge({ environment }: { environment: DeploymentEnvironment }) {
  return (
    <Box
      component="aside"
      aria-label={messages.deploymentEnvironment}
      className={styles.banner}
      data-environment={environment}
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
      const saved = JSON.parse(sessionStorage.getItem(POSITION_KEY) || 'null') as Point | null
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
      sessionStorage.setItem(POSITION_KEY, JSON.stringify(position.current))
    } catch {
      // Keep the in-memory position for the lifetime of this layout.
    }
  }

  return (
    <Box ref={viewport} className={styles.viewport}>
      <Box ref={bounds} className={styles.safeArea}>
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
          className={styles.marker}
          data-environment={environment}
        >
          <Box component="span" className={styles.markerLabel}>
            {messages.environmentLabels[environment].toUpperCase()}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
