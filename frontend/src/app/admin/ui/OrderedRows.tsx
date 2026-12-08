import { useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { IconButton, type IconButtonProps, type Theme } from '@mui/material'
import { IconGripVertical } from '@tabler/icons-react'

export const orderedRowHeight = 52

export const orderedDropSx = {
  outline: '1px dashed',
  outlineColor: 'primary.main',
  outlineOffset: '-1px',
  borderRadius: 1,
} as const

export const orderedRowSx = {
  '&:hover': { bgcolor: 'action.hover' },
  transition: (theme: Theme) =>
    theme.transitions.create('transform', { duration: theme.transitions.duration.shortest }),
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  '&[data-drag-preview]': {
    boxShadow: (theme: Theme) => theme.shadows[6],
    bgcolor: 'background.paper',
  },
} as const

type DragSession = {
  id: string
  from: number
  destination: number
  step: number
  rows: { midpoint: number; height: number }[]
  list: HTMLElement
}

export function useOrderedRows(start: number, onMove: (id: string, destination: number) => void) {
  const active = useRef<DragSession>(null)
  const [dragged, setDragged] = useState<DragSession>()

  function begin(event: DragEvent, row: HTMLElement, id: string, from: number) {
    const list = row.parentElement
    if (!list) {
      return
    }
    const bounds = row.getBoundingClientRect()
    const top = list.getBoundingClientRect().top
    const rows = [...list.querySelectorAll(':scope > [data-order-row]')].map((child) => {
      const row = child.getBoundingClientRect()
      return { midpoint: row.top - top + row.height / 2, height: row.height }
    })
    active.current = {
      id,
      from,
      destination: from,
      rows,
      list,
      step: bounds.height + (Number.parseFloat(window.getComputedStyle(list).rowGap) || 0),
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
    row.dataset.dragPreview = ''
    event.dataTransfer.setDragImage(row, event.clientX - bounds.left, event.clientY - bounds.top)
    requestAnimationFrame(() => {
      delete row.dataset.dragPreview
      if (active.current?.id === id) {
        setDragged(active.current)
      }
    })
  }

  function finish() {
    active.current = null
    setDragged(undefined)
  }

  function destination(event: DragEvent, session: DragSession) {
    const offset = event.clientY - session.list.getBoundingClientRect().top
    const index = session.rows.findIndex((row) => offset < row.midpoint)
    const boundary = start + (index < 0 ? session.rows.length : index)
    return boundary > session.from ? boundary - 1 : boundary
  }

  function over(event: DragEvent) {
    const session = active.current
    if (!session) {
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const target = destination(event, session)
    if (target !== session.destination) {
      active.current = { ...session, destination: target }
      setDragged(active.current)
    }
  }

  function drop(event: DragEvent) {
    const session = active.current
    if (session) {
      event.preventDefault()
      const target = destination(event, session)
      if (target !== session.from) {
        onMove(session.id, target)
      }
      finish()
    }
  }

  function rowStyle(position: number): CSSProperties {
    if (!dragged) {
      return {}
    }
    const { from, destination, step } = dragged
    if (position === from) {
      return { opacity: 0, pointerEvents: 'none' }
    }
    const offset =
      position > from && position <= destination
        ? -step
        : position < from && position >= destination
          ? step
          : 0
    return { transform: offset ? `translateY(${String(offset)}px)` : undefined }
  }

  return { dragged, begin, finish, over, drop, rowStyle }
}

export function GripHandle({
  active,
  dragging,
  children,
  ...props
}: IconButtonProps & { active?: boolean; dragging?: boolean; children?: ReactNode }) {
  return (
    <IconButton
      {...props}
      size="small"
      sx={{
        cursor: props.disabled ? 'default' : dragging ? 'grabbing' : 'grab',
        width: 32,
        height: 42,
        borderRadius: 1,
        color: active ? 'primary.main' : 'text.secondary',
        bgcolor: active ? 'action.selected' : undefined,
        '[data-drag-preview] &': { bgcolor: 'action.selected', color: 'primary.main' },
      }}
    >
      {children ?? <IconGripVertical size={18} aria-hidden />}
    </IconButton>
  )
}
