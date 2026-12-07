import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react'
import {
  Box,
  Button,
  FormLabel,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  IconChevronDown,
  IconChevronUp,
  IconGripVertical,
  IconArrowsVertical,
} from '@tabler/icons-react'

import { DirectoryRow, EntityDirectoryPresentation } from '../EntityList/DirectoryParts'
import { Panel, Panels, panelPairQuery } from '../EditorPanels'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const radius = 4
const defaultWindow = 12
const orderColumns = '32px 36px minmax(0, 1fr) 32px'

type DragSession = {
  id: string
  from: number
  destination: number
  step: number
  rows: DOMRect[]
}

const orderHeadingHeight = 28
const orderRowGap = 0.5

export function TagOrderList<T extends { id: string }>({
  items,
  render,
  onChange,
  matching,
  positions = true,
  itemName,
  search,
  query = '',
  footer,
  changedIds,
  busy = false,
}: {
  items: T[]
  render: (item: T) => ReactNode
  onChange: (items: T[]) => void
  matching?: string[]
  positions?: boolean
  itemName: (item: T) => string
  search?: ReactNode
  query?: string
  footer?: (paging: ReactNode) => ReactNode
  changedIds?: ReadonlySet<string>
  busy?: boolean
}) {
  const positionInputId = useId()
  const [picked, setPicked] = useState<{ id: string; from: number }>()
  const drag = useRef<DragSession>(null)
  const [dragged, setDragged] = useState<DragSession>()
  const rows = useRef<HTMLOListElement>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const restoreFocus = useRef<string>(null)
  const [openTooltip, setOpenTooltip] = useState<string>()
  const [offset, setOffset] = useState(0)
  const [matchSelection, setMatchSelection] = useState<{ query: string; id: string }>({
    query,
    id: '',
  })
  const match =
    matchSelection.query === query ? Math.max(matching?.indexOf(matchSelection.id) ?? 0, 0) : 0
  function selectMatch(delta: number) {
    if (matching?.length) {
      setMatchSelection({
        query,
        id: matching[(match + delta + matching.length) % matching.length],
      })
    }
  }
  const [direct, setDirect] = useState<T>()
  const [target, setTarget] = useState('')
  const [status, setStatus] = useState('')
  const focus = matching?.length
    ? items.findIndex((item) => item.id === matching[match % matching.length])
    : -1
  const start =
    focus < 0
      ? Math.min(offset, Math.max(items.length - defaultWindow, 0))
      : Math.max(focus - radius, 0)
  const end = Math.min(items.length, start + (focus < 0 ? defaultWindow : radius * 2 + 1))

  const paging = (positions ? items.length > 0 : items.length > defaultWindow) && (
    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
      {positions && (
        <Typography variant="body2" color="text.secondary">
          {labels.positions
            .replace('{start}', String(start + 1))
            .replace('{end}', String(end))
            .replace('{total}', String(items.length))}
        </Typography>
      )}
      {(positions || focus < 0) && (
        <>
          <Button
            disabled={busy || focus >= 0 || start === 0}
            onClick={() => {
              setOffset(Math.max(0, start - defaultWindow))
            }}
          >
            {labels.previous}
          </Button>
          <Button
            disabled={busy || focus >= 0 || end >= items.length}
            onClick={() => {
              setOffset(end)
            }}
          >
            {labels.next}
          </Button>
        </>
      )}
    </Stack>
  )

  useLayoutEffect(() => {
    if (restoreFocus.current) {
      handles.current.get(restoreFocus.current)?.focus({ preventScroll: true })
      restoreFocus.current = null
    }
  }, [items])

  function move(id: string, destination: number, keyboard = false) {
    const current = items.findIndex((item) => item.id === id)
    if (current < 0 || destination < 0 || destination >= items.length || destination === current) {
      return
    }
    const next = [...items]
    const [item] = next.splice(current, 1)
    next.splice(destination, 0, item)
    if (focus < 0 && (destination < start || destination >= end)) {
      setOffset(Math.max(0, destination - radius))
    }
    if (keyboard) {
      restoreFocus.current = id
    }
    if (matching?.length) {
      setMatchSelection({ query, id: matching[match] })
    }
    onChange(next)
    const confirmation = labels.movedNamed
      .replace('{name}', itemName(item))
      .replace('{position}', String(destination + 1))
      .replace('{total}', String(items.length))
    setStatus(confirmation)
  }

  function startDrag(event: DragEvent<HTMLLIElement>, id: string, from: number) {
    const list = rows.current
    if (!list) {
      return
    }
    const row = event.currentTarget
    const bounds = row.getBoundingClientRect()
    const positions = Array.from(list.children, (child) => child.getBoundingClientRect())
    const session = {
      id,
      from,
      destination: from,
      step: bounds.height + (Number.parseFloat(window.getComputedStyle(list).rowGap) || 0),
      rows: positions,
    }

    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
    row.dataset.dragPreview = ''
    event.dataTransfer.setDragImage(row, event.clientX - bounds.left, event.clientY - bounds.top)
    drag.current = session
    setOpenTooltip(undefined)
    requestAnimationFrame(() => {
      delete row.dataset.dragPreview
      if (drag.current?.id === id) {
        setDragged(drag.current)
      }
    })
  }

  function prospectivePosition(event: DragEvent<HTMLOListElement>, session: DragSession) {
    const index = session.rows.findIndex((rect) => event.clientY < rect.top + rect.height / 2)
    const boundary = index < 0 ? end : start + index
    return boundary > session.from ? boundary - 1 : boundary
  }

  function finishDrag() {
    drag.current = null
    setDragged(undefined)
  }

  return (
    <Stack gap={2}>
      {(search || matching !== undefined) && (
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" inert={busy}>
          {search && <Box sx={{ width: 'min(100%, 20.25rem)' }}>{search}</Box>}
          {matching !== undefined && (
            <>
              <Typography role="status" variant="listingMetadata" color="text.secondary">
                {matching.length > 0
                  ? pluralCount(matching.length, labels.orderMatches)
                      .replace('{number}', String((match % matching.length) + 1))
                      .replace('{position}', String(focus + 1))
                  : labels.noMatches}
              </Typography>
              <Stack direction="row" sx={{ ml: 'auto' }}>
                <IconButton
                  size="small"
                  aria-label={labels.previousMatch}
                  disabled={matching.length < 2}
                  onClick={() => {
                    selectMatch(-1)
                  }}
                >
                  <IconChevronUp size={18} />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={labels.nextMatch}
                  disabled={matching.length < 2}
                  onClick={() => {
                    selectMatch(1)
                  }}
                >
                  <IconChevronDown size={18} />
                </IconButton>
              </Stack>
            </>
          )}
        </Stack>
      )}
      <Panels align="start" columns={direct ? 'minmax(0, 1fr) 17.125rem' : 'minmax(0, 1fr)'}>
        <Stack minWidth={0}>
          <Stack gap={orderRowGap} inert={busy}>
            {positions && (
              <Box
                aria-hidden
                sx={{
                  display: 'grid',
                  gridTemplateColumns: orderColumns,
                  columnGap: 1,
                  paddingInlineStart: 0.75,
                  paddingInlineEnd: 1.25,
                  minHeight: orderHeadingHeight,
                  alignItems: 'center',
                }}
              >
                <Typography
                  variant="listingMetadata"
                  color="text.secondary"
                  sx={{ gridColumn: '1 / 3', pl: 1.125 }}
                >
                  {labels.position}
                </Typography>
                <Typography variant="listingMetadata" color="text.secondary" sx={{ pl: 1 }}>
                  {labels.tagOrGroup}
                </Typography>
              </Box>
            )}
            <EntityDirectoryPresentation>
              <Stack
                component="ol"
                gap={0.5}
                ref={rows}
                start={start + 1}
                sx={{
                  m: 0,
                  p: 0,
                  listStyle: 'none',
                  position: 'relative',
                  ...(dragged && {
                    cursor: 'grabbing',
                    '&::before': {
                      content: '""',
                      position: 'absolute',
                      insetInline: 0,
                      top: (dragged.destination - start) * dragged.step,
                      height: dragged.rows[dragged.from - start]?.height,
                      border: '1px dashed',
                      borderColor: 'primary.main',
                      borderRadius: 1,
                      pointerEvents: 'none',
                    },
                    '&::after': { content: '""', position: 'absolute', inset: 0, zIndex: 3 },
                  }),
                }}
                onDragEnter={(event) => {
                  if (drag.current) {
                    event.preventDefault()
                  }
                }}
                onDragOver={(event) => {
                  const session = drag.current
                  if (session) {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    const destination = prospectivePosition(event, session)
                    if (destination !== session.destination) {
                      drag.current = { ...session, destination }
                      setDragged(drag.current)
                    }
                  }
                }}
                onDrop={(event) => {
                  const session = drag.current
                  if (session) {
                    event.preventDefault()
                    move(session.id, prospectivePosition(event, session))
                    finishDrag()
                  }
                }}
              >
                {items.slice(start, end).map((item, index) => {
                  const position = start + index
                  const placeholder = dragged?.id === item.id
                  const active = picked?.id === item.id || dragged?.id === item.id
                  let shift = 0
                  if (dragged) {
                    const { from, destination, step } = dragged
                    if (position > from && position <= destination) {
                      shift = -step
                    } else if (position < from && position >= destination) {
                      shift = step
                    }
                  }
                  return (
                    <DirectoryRow
                      key={item.id}
                      reorderable={positions ? 'listing' : 'editor'}
                      dirty={changedIds?.has(item.id)}
                      currentMatch={position === focus}
                      columns={{
                        xs: positions ? orderColumns : '32px minmax(0, 1fr)',
                      }}
                      style={
                        {
                          '--admin-order-offset':
                            shift === 0 ? 'none' : `translateY(${String(shift)}px)`,
                          opacity: placeholder ? 0 : undefined,
                          pointerEvents: placeholder ? 'none' : undefined,
                        } as CSSProperties
                      }
                      onDragStart={(event) => {
                        startDrag(event, item.id, position)
                      }}
                      onDragEnd={finishDrag}
                    >
                      <Tooltip
                        title={labels.reorderItem}
                        open={!dragged && openTooltip === item.id}
                        onOpen={() => {
                          if (!drag.current) {
                            setOpenTooltip(item.id)
                          }
                        }}
                        onClose={() => {
                          setOpenTooltip(undefined)
                        }}
                        disableTouchListener
                      >
                        <IconButton
                          size="small"
                          ref={(element) => {
                            if (element) {
                              handles.current.set(item.id, element)
                            } else {
                              handles.current.delete(item.id)
                            }
                          }}
                          draggable
                          sx={{
                            cursor: dragged ? 'grabbing' : 'grab',
                            width: 32,
                            height: positions ? 42 : 36,
                            borderRadius: 1,
                            color: active ? 'primary.main' : 'text.secondary',
                            bgcolor: active ? 'action.selected' : undefined,
                            '[data-drag-preview] &': {
                              bgcolor: 'action.selected',
                              color: 'primary.main',
                            },
                          }}
                          aria-label={labels.reorderPosition.replace(
                            '{position}',
                            String(position + 1),
                          )}
                          aria-pressed={picked?.id === item.id}
                          onKeyDown={(event) => {
                            if (event.key === ' ') {
                              event.preventDefault()
                              if (picked?.id === item.id) {
                                setPicked(undefined)
                                setStatus(labels.orderDropped)
                              } else {
                                setPicked({ id: item.id, from: position })
                                setStatus(
                                  labels.orderPicked.replace('{position}', String(position + 1)),
                                )
                              }
                            } else if (picked?.id === item.id) {
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                move(item.id, picked.from, true)
                                setPicked(undefined)
                                setStatus(labels.orderCanceled)
                              } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                event.preventDefault()
                                move(item.id, position + (event.key === 'ArrowDown' ? 1 : -1), true)
                              }
                            }
                          }}
                        >
                          <IconGripVertical size={18} />
                        </IconButton>
                      </Tooltip>
                      {positions && (
                        <Typography variant="listingMetadata" color="text.secondary">
                          {position + 1}
                        </Typography>
                      )}
                      <Box flex={1} minWidth={0}>
                        {render(item)}
                      </Box>
                      {positions && (
                        <Tooltip
                          title={labels.moveTo}
                          disableHoverListener={Boolean(dragged)}
                          disableFocusListener={Boolean(dragged)}
                        >
                          <IconButton
                            size="small"
                            sx={{
                              width: 32,
                              height: 40,
                              borderRadius: 1,
                              ...(direct?.id === item.id && {
                                bgcolor: 'action.selected',
                                color: 'primary.main',
                              }),
                            }}
                            aria-label={labels.moveFrom.replace('{position}', String(position + 1))}
                            aria-expanded={direct?.id === item.id}
                            onClick={() => {
                              setDirect((current) => (current?.id === item.id ? undefined : item))
                              setTarget(String(position + 1))
                            }}
                          >
                            <IconArrowsVertical size={18} />
                          </IconButton>
                        </Tooltip>
                      )}
                    </DirectoryRow>
                  )
                })}
              </Stack>
            </EntityDirectoryPresentation>
            {!footer && paging}
            <Box
              role="status"
              sx={{
                position: 'absolute',
                width: '1px',
                height: '1px',
                overflow: 'hidden',
                clipPath: 'inset(50%)',
              }}
            >
              {status}
            </Box>
          </Stack>
          {footer?.(paging)}
        </Stack>
        {direct && (
          <Box
            inert={busy}
            sx={(theme) => ({
              [panelPairQuery]: {
                pt: positions
                  ? `calc(${String(orderHeadingHeight)}px + ${theme.spacing(orderRowGap)})`
                  : 0,
              },
            })}
          >
            <Panel title={labels.moveTo} elevated>
              <Stack gap={1.25}>
                {render(direct)}
                <Typography variant="body2" color="text.secondary">
                  {labels.currentPosition
                    .replace(
                      '{position}',
                      String(items.findIndex((item) => item.id === direct.id) + 1),
                    )
                    .replace('{total}', String(items.length))}
                </Typography>
                <FormLabel htmlFor={positionInputId} required>
                  {labels.newPosition}
                </FormLabel>
                <Stack direction="row" gap={1} alignItems="center">
                  <TextField
                    id={positionInputId}
                    type="number"
                    required
                    value={target}
                    sx={{
                      maxWidth: 100,
                      '& .MuiOutlinedInput-root': { height: 'var(--admin-touch-target)' },
                    }}
                    onChange={(event) => {
                      setTarget(event.target.value)
                    }}
                    slotProps={{ htmlInput: { min: 1, max: items.length, step: 1 } }}
                  />
                  <Button
                    variant="outlined"
                    sx={{ alignSelf: 'center' }}
                    disabled={
                      !(
                        Number.isInteger(Number(target)) &&
                        Number(target) >= 1 &&
                        Number(target) <= items.length
                      )
                    }
                    onClick={() => {
                      move(direct.id, Number(target) - 1)
                      setDirect(undefined)
                    }}
                  >
                    {labels.move}
                  </Button>
                </Stack>
              </Stack>
            </Panel>
          </Box>
        )}
      </Panels>
    </Stack>
  )
}
