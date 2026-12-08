import { Fragment, useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import {
  Box,
  Button,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { IconDotsVertical, IconGripVertical } from '@tabler/icons-react'
import { AdminDialog } from './AdminDialog'
import { EditorActionRow } from './EditorActions'
import { EditorTablePagination } from './EditorTablePagination'
import { FieldHelp } from './FieldHelp'
import { Panel } from './EditorPanels'
import { templateStages } from './RouteScope'
import { UploadButton } from './UploadButton'
import { encodeRouteFile } from '@/admin/routeUploads'
import { text, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'

const labels = messages.trackCollections
const copy = labels.management
const actions = messages.confirmActions
const pageSizes = [20, 50, 100] as const

export type StageWrite = (
  path: string,
  method: 'PUT' | 'POST' | 'DELETE',
  body?: Json | (() => Promise<Json>),
) => Promise<Record<string, Json> | undefined>

type Stage = Record<string, Json>
type Failure = { target: string; message: string }

const mobileTable = {
  '& thead': {
    position: { xs: 'absolute', md: 'static' },
    width: { xs: '1px', md: 'auto' },
    height: { xs: '1px', md: 'auto' },
    clipPath: { xs: 'inset(50%)', md: 'none' },
  },
  '& tbody': { display: { xs: 'block', md: 'table-row-group' } },
  display: { xs: 'block', md: 'table' },
  '& tbody [data-itinerary-stage]': {
    display: { xs: 'grid', md: 'table-row' },
    gridTemplateColumns: '3ch minmax(0, 1fr) var(--admin-touch-target)',
  },
  '& [data-itinerary-grip]': { display: { xs: 'none', md: 'table-cell' } },
  '& th, & td': {
    px: 1,
    py: 0.75,
    overflowWrap: 'anywhere',
    verticalAlign: 'middle',
  },
  '& thead th': { height: 'var(--admin-field-height)', whiteSpace: 'nowrap', py: 0 },
  '& [data-itinerary-stage] td, & [data-itinerary-stage] th': { py: { md: 0.375 } },
  '& [data-itinerary-stage] > *': { borderBottom: { xs: 0, md: undefined } },
  '& [data-itinerary-stage]': {
    borderBottom: { xs: 1, md: 0 },
    borderColor: 'divider',
  },
  '& [data-itinerary-meta]': {
    gridColumn: 2,
    py: { xs: 0.25, md: 0.75 },
    typography: 'body2',
    color: 'text.secondary',
  },
  '& [data-itinerary-name]': { gridColumn: 2, gridRow: 1, fontWeight: 500 },
  '& [data-itinerary-position]': { gridColumn: 1, gridRow: 1, fontVariantNumeric: 'tabular-nums' },
  '& [data-itinerary-actions]': { gridColumn: 3, gridRow: '1 / span 4', px: 0, textAlign: 'end' },
  '& [data-itinerary-end]': { pb: { xs: 1, md: 0.75 } },
} as const

function visibleText(value: Json | undefined) {
  return text(value) || copy.missingValue
}

function endpoints(stage: Stage, reversed = false) {
  return [
    visibleText(stage[reversed ? 'end' : 'start']),
    visibleText(stage[reversed ? 'start' : 'end']),
  ].join(' → ')
}

function ReversalPreview({ stages }: { stages: Stage[] }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} sx={{ mt: 2 }}>
      {[false, true].map((reversed) => (
        <Stack key={String(reversed)} gap={0.75} sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2">{reversed ? copy.reversed : copy.current}</Typography>
          <TableContainer sx={{ maxHeight: 'min(28vh, 20rem)', border: 1, borderColor: 'divider' }}>
            <Table size="small" aria-label={reversed ? copy.reversed : copy.current}>
              <TableBody>
                {(reversed ? stages.toReversed() : stages).map((stage, index) => (
                  <TableRow key={text(stage.id)}>
                    <TableCell padding="none" sx={{ px: 1, fontVariantNumeric: 'tabular-nums' }}>
                      {index + 1}
                    </TableCell>
                    <TableCell sx={{ px: 1 }}>{endpoints(stage, reversed)}</TableCell>
                    <TableCell align="right" sx={{ px: 1 }} aria-label={copy.official}>
                      {visibleText(stage.stage)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Stack>
      ))}
    </Stack>
  )
}

export function StageManagement({
  stages,
  version,
  editable,
  restrictions,
  busy,
  dirty,
  issues,
  write,
}: {
  stages: Stage[]
  version: string
  editable: boolean
  restrictions: string[]
  busy: boolean
  dirty: boolean
  issues: Record<string, string>
  write: StageWrite
}) {
  const id = useId()
  const [offset, setOffset] = useState(0)
  const [pageSize, setPageSize] = useState<number>(pageSizes[0])
  const [menu, setMenu] = useState<{ stage: Stage; anchor: HTMLElement }>()
  const [dragged, setDragged] = useState('')
  const [dropTarget, setDropTarget] = useState('')
  const [focusStage, setFocusStage] = useState('')
  const [failure, setFailure] = useState<Failure>()
  const [moveStage, setMoveStage] = useState<Stage>()
  const [position, setPosition] = useState('')
  const positionInput = useRef<HTMLInputElement>(null)
  const rowActions = useRef(new Map<string, HTMLButtonElement>())
  const addInput = useRef<HTMLInputElement>(null)
  const uploadInput = useRef<HTMLInputElement>(null)
  const uploadStage = useRef('')
  const total = stages.length
  const page = Math.min(Math.floor(offset / pageSize), Math.max(0, Math.ceil(total / pageSize) - 1))
  const first = page * pageSize
  const disabled = !editable || busy || dirty
  const positionOf = (stage: Stage) => stages.findIndex(({ id }) => id === stage.id) + 1

  useEffect(() => {
    if (focusStage && !busy) {
      const target = focusStage === 'add' ? addInput.current : rowActions.current.get(focusStage)
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    }
  }, [busy, first, focusStage])

  function reveal(updated: Record<string, Json>, stageId: string) {
    const index = templateStages(updated).findIndex(({ id }) => id === stageId)
    setOffset(Math.max(0, index))
    setFocusStage(index >= 0 ? stageId : 'add')
  }

  async function perform(
    target: string,
    run: () => ReturnType<StageWrite>,
    focus: (updated: Record<string, Json>) => string,
  ) {
    setFailure(undefined)
    setFocusStage('')
    try {
      const updated = await run()
      if (updated) {
        reveal(updated, focus(updated))
        return true
      }
    } catch (error) {
      setFailure({ target, message: error instanceof Error ? error.message : messages.saveFailed })
    }
    return false
  }

  function upload(file: File, stageId?: string) {
    const path = stageId ? `/stages/${stageId}/geometry` : '/stages'
    void perform(
      stageId ?? 'add',
      () => write(path, stageId ? 'PUT' : 'POST', () => encodeRouteFile(file)),
      (updated) => stageId ?? text(templateStages(updated).at(-1)?.id),
    )
  }

  async function move(stageId: string, target: number, feedback: string) {
    return perform(
      feedback,
      () => write(`/stages/${stageId}/position`, 'PUT', { position: target, version }),
      () => stageId,
    )
  }

  function prepareMove(stage: Stage) {
    setMenu(undefined)
    setFailure(undefined)
    setPosition(String(positionOf(stage)))
    setMoveStage(stage)
  }

  async function submitMove() {
    if (!moveStage || disabled) {
      return
    }
    const target = Number(position)
    if (!/^\d+$/.test(position) || target < 1 || target > total) {
      setFailure({
        target: 'position',
        message: copy.positionError.replace('{count}', String(total)),
      })
      positionInput.current?.focus()
      return
    }
    if (await move(text(moveStage.id), target, 'position')) {
      setMoveStage(undefined)
    }
  }

  async function remove(stage: Stage) {
    setMenu(undefined)
    const index = positionOf(stage) - 1
    const name = visibleText(stage.name)
    if (
      await confirmAdmin(
        'removeStage',
        copy.removeConfirm.replace('{name}', name).replace('{position}', String(index + 1)),
      )
    ) {
      await perform(
        text(stage.id),
        () => write(`/stages/${text(stage.id)}`, 'DELETE'),
        (updated) => {
          const remaining = templateStages(updated)
          return text(remaining.at(Math.min(index, remaining.length - 1))?.id)
        },
      )
    }
  }

  async function reverse() {
    if (
      await confirmAdmin(
        'reverseItinerary',
        copy.reverseConfirm.replace('{count}', String(total)),
        undefined,
        undefined,
        <ReversalPreview stages={stages} />,
      )
    ) {
      await perform(
        'reverse',
        () => write('/itinerary/reverse', 'POST', { version }),
        (updated) => text(templateStages(updated)[0]?.id),
      )
    }
  }

  function errorFor(target: string) {
    return failure?.target === target ? failure.message : undefined
  }

  function openMenu(event: MouseEvent<HTMLButtonElement>, stage: Stage) {
    setMenu({ stage, anchor: event.currentTarget })
  }

  return (
    <Panel>
      <Stack gap={1.5}>
        <Stack
          direction="row"
          useFlexGap
          flexWrap="wrap"
          alignItems="center"
          justifyContent="space-between"
          gap={1}
        >
          <Typography color="text.secondary">
            {total === 1 ? copy.single : copy.count.replace('{count}', String(total))}
          </Typography>
          <EditorActionRow inline>
            <Stack gap={1} alignItems="flex-start">
              <Button
                variant="outlined"
                disabled={disabled || total < 2}
                onClick={() => void reverse()}
              >
                {actions.reverseItinerary.button}
              </Button>
              {errorFor('reverse') && <FieldHelp error>{errorFor('reverse')}</FieldHelp>}
            </Stack>
            <UploadButton
              label={labels.addStage}
              inputRef={addInput}
              variant="contained"
              accept=".gpx"
              disabled={disabled}
              error={errorFor('add') ?? issues.stages}
              onFiles={([file]) => {
                upload(file)
              }}
            />
          </EditorActionRow>
        </Stack>
        {(restrictions.length > 0 || (editable && dirty)) && (
          <FieldHelp component="div">
            {restrictions.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
            {editable && dirty && <div>{copy.saveDetails}</div>}
          </FieldHelp>
        )}
        {total === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {copy.empty}
          </Typography>
        ) : (
          <>
            <TableContainer>
              <Table role="table" size="small" aria-label={copy.title} sx={mobileTable}>
                <TableHead role="rowgroup">
                  <TableRow role="row">
                    <TableCell role="columnheader" data-itinerary-grip aria-label={copy.move} />
                    <TableCell role="columnheader">{copy.position}</TableCell>
                    <TableCell role="columnheader">{copy.official}</TableCell>
                    <TableCell role="columnheader">{labels.stageName}</TableCell>
                    <TableCell role="columnheader">{copy.start}</TableCell>
                    <TableCell role="columnheader">{copy.end}</TableCell>
                    <TableCell role="columnheader" aria-label={messages.field.actions} />
                  </TableRow>
                </TableHead>
                <TableBody role="rowgroup">
                  {stages.slice(first, first + pageSize).map((stage, index) => {
                    const stageId = text(stage.id)
                    const rowPosition = first + index + 1
                    const describe = (label: string) =>
                      label
                        .replace('{position}', String(rowPosition))
                        .replace('{name}', visibleText(stage.name))
                    const rowError = errorFor(stageId) ?? issues[`stages.${stageId}.geometry`]
                    const errorId = [id, stageId].join('-')
                    return (
                      <Fragment key={stageId}>
                        <TableRow
                          role="row"
                          data-itinerary-stage={stageId}
                          aria-describedby={rowError ? errorId : undefined}
                          selected={dropTarget === stageId}
                          onDragOver={(event) => {
                            if (!disabled && dragged && dragged !== stageId) {
                              event.preventDefault()
                              event.dataTransfer.dropEffect = 'move'
                              setDropTarget(stageId)
                            }
                          }}
                          onDragLeave={(event) => {
                            if (!(
                              event.relatedTarget instanceof Node &&
                              event.currentTarget.contains(event.relatedTarget)
                            )) {
                              setDropTarget('')
                            }
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            if (!disabled && dragged && dragged !== stageId) {
                              void move(dragged, rowPosition, dragged)
                            }
                            setDragged('')
                            setDropTarget('')
                          }}
                          sx={rowError ? { '& > *': { borderBottom: 0 } } : undefined}
                        >
                          <TableCell role="cell" data-itinerary-grip width={32}>
                            <Box
                              component="span"
                              draggable={!disabled}
                              aria-hidden
                              title={disabled ? undefined : describe(copy.drag)}
                              onDragStart={(event) => {
                                if (disabled) {
                                  event.preventDefault()
                                  return
                                }
                                setDragged(stageId)
                                event.dataTransfer.effectAllowed = 'move'
                                event.dataTransfer.setData('text/plain', stageId)
                              }}
                              onDragEnd={() => {
                                setDragged('')
                                setDropTarget('')
                              }}
                              sx={{
                                display: 'grid',
                                width: 32,
                                height: 32,
                                placeItems: 'center',
                                cursor: disabled ? 'default' : 'grab',
                                color: disabled ? 'text.disabled' : 'text.secondary',
                              }}
                            >
                              <IconGripVertical size={18} />
                            </Box>
                          </TableCell>
                          <TableCell role="cell" data-itinerary-position sx={{ width: { md: 64 } }}>
                            {rowPosition}
                          </TableCell>
                          <TableCell role="cell" data-itinerary-meta sx={{ width: { md: 90 } }}>
                            <CompactLabel label={copy.official} />
                            {visibleText(stage.stage)}
                          </TableCell>
                          <TableCell
                            role="rowheader"
                            scope="row"
                            component="th"
                            data-itinerary-name
                          >
                            {visibleText(stage.name)}
                          </TableCell>
                          <TableCell role="cell" data-itinerary-meta>
                            <CompactLabel label={copy.start} />
                            {visibleText(stage.start)}
                          </TableCell>
                          <TableCell role="cell" data-itinerary-meta data-itinerary-end>
                            <CompactLabel label={copy.end} />
                            {visibleText(stage.end)}
                          </TableCell>
                          <TableCell role="cell" data-itinerary-actions sx={{ width: { md: 44 } }}>
                            <IconButton
                              ref={(node) => {
                                if (node) {
                                  rowActions.current.set(stageId, node)
                                } else {
                                  rowActions.current.delete(stageId)
                                }
                              }}
                              size="medium"
                              disabled={disabled}
                              aria-label={describe(copy.actions)}
                              aria-describedby={rowError ? errorId : undefined}
                              aria-haspopup="menu"
                              aria-expanded={menu?.stage.id === stageId ? true : undefined}
                              aria-controls={menu?.stage.id === stageId ? id : undefined}
                              onClick={(event) => {
                                openMenu(event, stage)
                              }}
                            >
                              <IconDotsVertical size={18} aria-hidden />
                            </IconButton>
                          </TableCell>
                        </TableRow>
                        {rowError && (
                          <TableRow role="row">
                            <TableCell role="cell" colSpan={7}>
                              <FieldHelp id={errorId} error>
                                {rowError}
                              </FieldHelp>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <EditorTablePagination
              page={page}
              pageSize={pageSize}
              choices={pageSizes}
              sizeLabel={copy.pageSize}
              range={(from, to, count) =>
                copy.range
                  .replace('{first}', String(from))
                  .replace('{last}', String(to))
                  .replace('{total}', String(count))
              }
              total={total}
              disabled={busy}
              onPage={(next) => {
                setOffset(next * pageSize)
              }}
              onPageSize={setPageSize}
            />
          </>
        )}
      </Stack>
      <Menu
        anchorEl={menu?.anchor}
        open={Boolean(menu)}
        onClose={() => {
          setMenu(undefined)
        }}
        slotProps={{
          list: { id, 'aria-label': menu?.anchor.getAttribute('aria-label') ?? undefined },
        }}
      >
        <MenuItem
          onClick={() => {
            if (menu) {
              prepareMove(menu.stage)
            }
          }}
        >
          {copy.move}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) {
              uploadStage.current = text(menu.stage.id)
              setMenu(undefined)
              uploadInput.current?.click()
            }
          }}
        >
          {labels.replaceGeometry}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) {
              void remove(menu.stage)
            }
          }}
        >
          {labels.removeStage}
        </MenuItem>
      </Menu>
      <input
        ref={uploadInput}
        type="file"
        accept=".gpx"
        hidden
        aria-label={labels.replaceGeometry}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file && uploadStage.current && !disabled) {
            upload(file, uploadStage.current)
          }
        }}
      />
      <AdminDialog
        open={Boolean(moveStage)}
        title={copy.moveTitle}
        focusOnOpen={positionInput}
        onClose={() => {
          if (!busy) {
            setMoveStage(undefined)
          }
        }}
        actions={
          <>
            <Button disabled={busy} variant="contained" form={id + '-move'} type="submit">
              {copy.moveAction}
            </Button>
            <Button
              disabled={busy}
              variant="outlined"
              color="inherit"
              onClick={() => {
                setMoveStage(undefined)
              }}
            >
              {messages.cancel}
            </Button>
          </>
        }
      >
        {moveStage && (
          <Stack gap={1}>
            <Typography fontWeight={500}>{visibleText(moveStage.name)}</Typography>
            <Typography variant="body2" color="text.secondary">
              {copy.moveContext
                .replace('{position}', String(positionOf(moveStage)))
                .replace('{total}', String(total))
                .replace('{endpoints}', endpoints(moveStage))}
            </Typography>
            <Stack
              id={id + '-move'}
              component="form"
              gap={1}
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                void submitMove()
              }}
            >
              <TextField
                label={copy.newPosition}
                inputRef={positionInput}
                value={position}
                required
                disabled={busy}
                error={Boolean(errorFor('position'))}
                helperText={errorFor('position') ?? copy.moveHelp.replace('{count}', String(total))}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                onChange={(event) => {
                  setPosition(event.target.value)
                  setFailure(undefined)
                }}
              />
            </Stack>
          </Stack>
        )}
      </AdminDialog>
    </Panel>
  )
}

function CompactLabel({ label }: { label: string }) {
  return (
    <Box component="span" aria-hidden sx={{ display: { md: 'none' } }}>
      {label}
      {' · '}
    </Box>
  )
}
