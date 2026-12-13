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

import {
  DirectoryRow,
  EntityDirectoryPresentation,
} from '../EntityList/DirectoryParts/DirectoryParts'
import { GripHandle, useOrderedRows } from '../OrderedRows/OrderedRows'
import { OrderPageButtons, OrderPageSize } from '../EditorTablePagination/EditorTablePagination'
import { Panel, Panels } from '../EditorPanels/EditorPanels'
import { PersistenceControls } from '../PersistenceControls/PersistenceControls'
import { changedOrderIds } from '../orderChanges'
import styles from './OrderedTable.module.scss'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const RADIUS = 4
const windowSizes = [12, 20, 50] as const
const ORDER_COLUMNS = '32px 36px minmax(0, 1fr) 32px'
const ACTION_COLUMNS = '32px 36px minmax(0, 1fr) 32px 32px'

type OrderColumn<T> = { label: string; render: (item: T) => ReactNode }
type ManualOrder<T> = {
  onSave: (before: T[], order: T[]) => Promise<void>
  onDirtyChange: (dirty: boolean) => void
}
type OrderBehavior<T> =
  | { manual: ManualOrder<T>; onChange?: never; changedIds?: never }
  | { manual?: never; onChange: (items: T[]) => void; changedIds?: ReadonlySet<string> }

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
  const grid = rowActions ? ACTION_COLUMNS : ORDER_COLUMNS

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
      : Math.max(focus - RADIUS, 0)
  const end = Math.min(items.length, start + (focus < 0 ? pageWindow : RADIUS * 2 + 1))

  const paging = (positions ? items.length > 0 : items.length > pageWindow) && (
    <Stack direction="row" className={styles.pagination}>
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
    <Stack className={styles.workspace}>
      {(search || matching !== undefined) && (
        <Stack direction="row" inert={locked} className={styles.filters}>
          {search && <Box className={styles.search}>{search}</Box>}
          {matching !== undefined && (
            <>
              <Typography role="status" variant="listingMetadata" color="text.secondary">
                {matching.length > 0
                  ? pluralCount(matching.length, labels.orderMatches)
                      .replace('{number}', String((match % matching.length) + 1))
                      .replace('{position}', String(focus + 1))
                  : labels.noMatches}
              </Typography>
              <Stack direction="row" className={styles.actions}>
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
        <Stack className={styles.directory}>
          <Stack inert={locked} className={styles.rows}>
            {positions && (
              <Box
                aria-hidden
                className={styles.headings}
                style={{ '--admin-order-columns': grid }}
              >
                <Typography
                  variant="listingMetadata"
                  color="text.secondary"
                  className={styles.positionHeading}
                >
                  {labels.position}
                </Typography>
                <Box className={styles.customHeading}>
                  {columns ? (
                    <OrderColumns columns={columns} />
                  ) : (
                    <Typography
                      variant="listingMetadata"
                      color="text.secondary"
                      className={styles.defaultHeading}
                    >
                      {labels.tagOrGroup}
                    </Typography>
                  )}
                </Box>
              </Box>
            )}
            <EntityDirectoryPresentation>
              <Stack
                component="ol"
                ref={rows}
                data-ordered-table
                start={start + 1}
                className={styles.records}
                data-dragging={dragged ? true : undefined}
                style={
                  dragged && {
                    '--admin-drop-offset':
                      String((dragged.destination - start) * dragged.step) + 'px',
                    '--admin-drop-height':
                      String(dragged.rows[dragged.from - start]?.height ?? 0) + 'px',
                  }
                }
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
                      columns={positions ? grid : '32px minmax(0, 1fr)'}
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
                      <Box className={styles.customColumns}>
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
                            className={styles.position}
                            data-selected={direct?.id === item.id || undefined}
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
            <Box role="status" className={styles.announcement}>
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
          <Box inert={locked} className={styles.form} data-positions={positions || undefined}>
            <Panel title={labels.moveTo} elevated>
              <Stack className={styles.moveForm}>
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
                <Stack direction="row" className={styles.positionActions}>
                  <TextField
                    id={positionInputId}
                    type="number"
                    required
                    value={target}
                    className={styles.positionInput}
                    onChange={(event) => {
                      setTarget(event.target.value)
                    }}
                    slotProps={{ htmlInput: { min: 1, max: items.length, step: 1 } }}
                  />
                  <Button
                    variant="outlined"
                    className={styles.confirm}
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
      className={styles.columns}
      data-item={item ? true : undefined}
      style={{ '--admin-column-count': columns.length }}
    >
      {columns.map(({ label, render }) => (
        <Box key={label} className={styles.cell}>
          {item ? (
            <Box role="group" aria-label={label}>
              <Typography
                component="span"
                variant="listingMetadata"
                color="text.secondary"
                aria-hidden
                className={styles.label}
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
