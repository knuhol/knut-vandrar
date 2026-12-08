import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
import { IconChevronDown, IconChevronUp, IconArrowsVertical } from '@tabler/icons-react'

import { DirectoryRow, EntityDirectoryPresentation } from './EntityList/DirectoryParts'
import { GripHandle, orderedDropSx, useOrderedRows } from './OrderedRows'
import { OrderPageButtons, OrderPageSize } from './EditorTablePagination'
import { Panel, Panels, panelPairQuery } from './EditorPanels'
import { PersistenceControls } from './PersistenceControls'
import { changedOrderIds } from './orderChanges'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const radius = 4
const windowSizes = [12, 20, 50] as const
const orderColumns = '32px 36px minmax(0, 1fr) 32px'
const actionColumns = '32px 36px minmax(0, 1fr) 32px 32px'

type OrderColumn<T> = { label: string; render: (item: T) => ReactNode }
type ManualOrder<T> = {
  onSave: (before: T[], order: T[]) => Promise<void>
  onDirtyChange: (dirty: boolean) => void
}
type OrderBehavior<T> =
  | { manual: ManualOrder<T>; onChange?: never; changedIds?: never }
  | { manual?: never; onChange: (items: T[]) => void; changedIds?: ReadonlySet<string> }

const orderHeadingHeight = 28
const orderRowGap = 0.5

export function OrderedTable<T extends { id: string }>({
  items: saved,
  render,
  columns,
  rowActions,
  rowDetails,
  itemName,
  matchItem,
  positions = true,
  search,
  query = '',
  reveal,
  disabled = false,
  busy = false,
  manual,
  onChange,
  changedIds,
}: {
  items: T[]
  render: (item: T) => ReactNode
  columns?: OrderColumn<T>[]
  rowActions?: (item: T, position: number, move: () => void) => ReactNode
  rowDetails?: (item: T) => ReactNode
  itemName: (item: T) => string
  matchItem?: (item: T) => boolean
  positions?: boolean
  search?: ReactNode
  query?: string
  reveal?: { id: string }
  disabled?: boolean
  busy?: boolean
} & OrderBehavior<T>) {
  const [draft, setDraft] = useState<{ before: T[]; order: T[] }>()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const items = draft?.order ?? saved
  const modified = draft ? changedOrderIds(draft.before, draft.order) : changedIds
  const dirty = Boolean(draft && modified?.size)
  const reportDirty = manual?.onDirtyChange
  useEffect(() => {
    reportDirty?.(dirty || pending)
    return () => {
      reportDirty?.(false)
    }
  }, [dirty, pending, reportDirty])
  const locked = busy || pending
  const canMove = !disabled && !locked
  const matching = matchItem
    ? items.filter((item) => matchItem(item)).map((item) => item.id)
    : undefined
  const grid = rowActions ? actionColumns : orderColumns

  async function save() {
    if (!manual || !draft || !dirty || !canMove) {
      return
    }
    setFailure('')
    setPending(true)
    try {
      await manual.onSave(draft.before, draft.order)
      setDraft(undefined)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setPending(false)
    }
  }

  const positionInputId = useId()
  const [picked, setPicked] = useState<{ id: string; from: number }>()
  const [pageWindow, setPageWindow] = useState<number>(windowSizes[0])
  const rows = useRef<HTMLOListElement>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const restoreFocus = useRef<string>(null)
  const [openTooltip, setOpenTooltip] = useState<string>()
  const [offset, setOffset] = useState(0)
  const [lastReveal, setLastReveal] = useState(reveal)
  if (reveal !== lastReveal) {
    setLastReveal(reveal)
    if (reveal) {
      const row = saved.findIndex(({ id }) => id === reveal.id)
      if (row >= 0) {
        setOffset(Math.floor(row / pageWindow) * pageWindow)
      }
    }
  }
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
      ? Math.min(offset, Math.max(0, Math.floor((items.length - 1) / pageWindow) * pageWindow))
      : Math.max(focus - radius, 0)
  const end = Math.min(items.length, start + (focus < 0 ? pageWindow : radius * 2 + 1))

  const paging = (positions ? items.length > 0 : items.length > pageWindow) && (
    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
      {positions && (
        <Typography variant="body2" color="text.secondary">
          {labels.positions
            .replace('{start}', String(start + 1))
            .replace('{end}', String(end))
            .replace('{total}', String(items.length))}
        </Typography>
      )}
      {positions && (
        <OrderPageSize
          size={pageWindow}
          choices={windowSizes}
          disabled={locked || focus >= 0}
          label={messages.templatePreparation.itemsPerPage}
          onChange={(size) => {
            setPageWindow(size)
            setOffset(Math.floor(start / size) * size)
          }}
        />
      )}
      {(positions || focus < 0) && (
        <OrderPageButtons
          previousDisabled={locked || focus >= 0 || start === 0}
          nextDisabled={locked || focus >= 0 || end >= items.length}
          onPrevious={() => {
            setOffset(Math.max(0, start - pageWindow))
          }}
          onNext={() => {
            setOffset(end)
          }}
          labels={[labels.previous, labels.next]}
        />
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
    if (
      !canMove ||
      current < 0 ||
      destination < 0 ||
      destination >= items.length ||
      destination === current
    ) {
      return
    }
    const next = [...items]
    const [item] = next.splice(current, 1)
    next.splice(destination, 0, item)
    if (focus < 0 && (destination < start || destination >= end)) {
      setOffset(Math.floor(destination / pageWindow) * pageWindow)
    }
    if (keyboard) {
      restoreFocus.current = id
    }
    if (matching?.length) {
      setMatchSelection({ query, id: matching[match] })
    }
    setFailure('')
    if (manual) {
      const before = draft?.before ?? saved
      setDraft(changedOrderIds(before, next).size > 0 ? { before, order: next } : undefined)
    } else {
      onChange(next)
    }
    const confirmation = labels.movedNamed
      .replace('{name}', itemName(item))
      .replace('{position}', String(destination + 1))
      .replace('{total}', String(items.length))
    setStatus(confirmation)
  }

  function openPosition(item: T, position: number) {
    setDirect((current) => (current?.id === item.id ? undefined : item))
    setTarget(String(position + 1))
  }

  const ordering = useOrderedRows(start, move)
  const { dragged } = ordering

  return (
    <Stack gap={2}>
      {(search || matching !== undefined) && (
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" inert={locked}>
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
          <Stack gap={orderRowGap} inert={locked}>
            {positions && (
              <Box
                aria-hidden
                sx={{
                  display: 'grid',
                  gridTemplateColumns: grid,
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
                <Box sx={{ minWidth: 0, containerType: 'inline-size' }}>
                  {columns ? (
                    <OrderColumns columns={columns} />
                  ) : (
                    <Typography variant="listingMetadata" color="text.secondary" sx={{ pl: 1 }}>
                      {labels.tagOrGroup}
                    </Typography>
                  )}
                </Box>
              </Box>
            )}
            <EntityDirectoryPresentation>
              <Stack
                component="ol"
                gap={0.5}
                ref={rows}
                data-ordered-table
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
                      ...orderedDropSx,
                      pointerEvents: 'none',
                    },
                    '&::after': { content: '""', position: 'absolute', inset: 0, zIndex: 3 },
                  }),
                }}
                onDragOver={ordering.over}
                onDrop={ordering.drop}
              >
                {items.slice(start, end).map((item, index) => {
                  const position = start + index
                  const active = picked?.id === item.id || dragged?.id === item.id
                  return (
                    <DirectoryRow
                      key={item.id}
                      reorderable={positions ? 'listing' : 'editor'}
                      dirty={modified?.has(item.id)}
                      currentMatch={position === focus}
                      columns={{
                        xs: positions ? grid : '32px minmax(0, 1fr)',
                      }}
                      style={ordering.rowStyle(position)}
                      onDragStart={(event) => {
                        if (!canMove) {
                          return
                        }
                        setOpenTooltip(undefined)
                        ordering.begin(event, event.currentTarget, item.id, position)
                      }}
                      onDragEnd={ordering.finish}
                    >
                      <Tooltip
                        title={labels.reorderItem}
                        open={!dragged && openTooltip === item.id}
                        onOpen={() => {
                          if (!dragged) {
                            setOpenTooltip(item.id)
                          }
                        }}
                        onClose={() => {
                          setOpenTooltip(undefined)
                        }}
                        disableTouchListener
                      >
                        <GripHandle
                          ref={(element) => {
                            if (element) {
                              handles.current.set(item.id, element)
                            } else {
                              handles.current.delete(item.id)
                            }
                          }}
                          draggable={canMove}
                          disabled={!canMove}
                          active={active}
                          dragging={Boolean(dragged)}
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
                        />
                      </Tooltip>
                      {positions && (
                        <Typography variant="listingMetadata" color="text.secondary">
                          {position + 1}
                        </Typography>
                      )}
                      <Box minWidth={0} sx={{ containerType: 'inline-size' }}>
                        {columns ? <OrderColumns columns={columns} item={item} /> : render(item)}
                        {rowDetails?.(item)}
                      </Box>
                      {positions && (
                        <Tooltip
                          title={labels.moveTo}
                          disableHoverListener={Boolean(dragged)}
                          disableFocusListener={Boolean(dragged)}
                        >
                          <IconButton
                            size="small"
                            disabled={!canMove}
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
                              openPosition(item, position)
                            }}
                          >
                            <IconArrowsVertical size={18} />
                          </IconButton>
                        </Tooltip>
                      )}
                      {rowActions?.(item, position + 1, () => {
                        openPosition(item, position)
                      })}
                    </DirectoryRow>
                  )
                })}
              </Stack>
            </EntityDirectoryPresentation>
            {!manual && paging}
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
          {manual && (
            <PersistenceControls
              signature={dirty ? items.map((item) => item.id).join(',') : ''}
              automatic={false}
              pending={pending}
              failure={failure || undefined}
              action={labels.saveOrder}
              mobileAction={labels.saveOrder}
              blocked={disabled || (busy && !pending) ? 'reported-elsewhere' : false}
              secondaryActions={paging}
              onSave={save}
            />
          )}
        </Stack>
        {direct && (
          <Box
            inert={locked}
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
                      !canMove ||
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

function OrderColumns<T>({ columns, item }: { columns: OrderColumn<T>[]; item?: T }) {
  return (
    <Box
      sx={{
        gridTemplateColumns: item ? 'minmax(0, 1fr)' : undefined,
        display: item ? 'grid' : 'none',
        columnGap: 1,
        '@container (min-width: 24rem)': {
          display: 'grid',
          gridTemplateColumns: `repeat(${String(columns.length)}, minmax(0, 1fr))`,
        },
      }}
    >
      {columns.map(({ label, render }) => (
        <Box key={label} minWidth={0} sx={{ overflowWrap: 'anywhere' }}>
          {item ? (
            <Box role="group" aria-label={label}>
              <Typography
                component="span"
                variant="listingMetadata"
                color="text.secondary"
                aria-hidden
                sx={{ '@container (min-width: 24rem)': { display: 'none' } }}
              >
                {label} ·{' '}
              </Typography>
              {render(item)}
            </Box>
          ) : (
            <Typography variant="listingMetadata" color="text.secondary">
              {label}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  )
}
