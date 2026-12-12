import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { IconButton, Menu, MenuItem, Stack, Typography } from '@mui/material'
import { IconDotsVertical } from '@tabler/icons-react'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { OrderedTable } from '../OrderedTable/OrderedTable'
import { Panel } from '../EditorPanels/EditorPanels'
import { OperationStatus } from '../PersistenceControls/PersistenceControls'
import { templateStageLabel, templateStages } from '../RouteScope/RouteScope'
import { UploadButton } from '../UploadButton/UploadButton'
import styles from './StageManagement.module.scss'
import { encodeRouteFile } from '@/admin/routeUploads'
import { text, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'
import { confirmAdmin } from '@/admin/confirm'

const labels = messages.trackCollections
const copy = labels.management

export type StageWrite = (
  path: string,
  method: 'PUT' | 'POST' | 'DELETE',
  body?: Json | (() => Promise<Json>),
) => Promise<Record<string, Json> | undefined>

type Stage = Record<string, Json> & { id: string }
type Failure = { target: string; message: string }

const columns = [
  { field: 'stage', label: copy.official },
  { field: 'route_name', label: labels.routeName },
  { field: 'start', label: copy.start },
  { field: 'end', label: copy.end },
].map(({ field, label }) => ({
  label,
  render: (stage: Stage) => (
    <Typography variant={field === 'route_name' ? 'listingName' : 'listingMetadata'}>
      {text(stage[field]) || copy.missingValue}
    </Typography>
  ),
}))

export function StageManagement({
  stages,
  editable,
  restrictions,
  busy,
  pending,
  dirty,
  orderDirty,
  onOrderDirtyChange,
  issues,
  write,
  writeOrder,
}: {
  stages: Record<string, Json>[]
  editable: boolean
  restrictions: string[]
  busy: boolean
  pending: boolean
  dirty: boolean
  orderDirty: boolean
  onOrderDirtyChange: (dirty: boolean) => void
  issues: Record<string, string>
  write: StageWrite
  writeOrder: (before: string[], order: string[]) => Promise<void>
}) {
  const [menu, setMenu] = useState<{
    stage: Stage
    anchor: HTMLElement
    position: number
    move: () => void
  }>()
  const [focusStage, setFocusStage] = useState<{ id: string }>()
  const [failure, setFailure] = useState<Failure>()
  const rowActions = useRef(new Map<string, HTMLButtonElement>())
  const addInput = useRef<HTMLInputElement>(null)
  const uploadInput = useRef<HTMLInputElement>(null)
  const uploadStage = useRef('')
  const entries = stages.map((stage) => ({ ...stage, id: text(stage.id) }))
  const total = entries.length
  const orderDisabled = !editable || dirty
  const actionsDisabled = orderDisabled || busy || orderDirty

  useEffect(() => {
    if (!focusStage || busy) {
      return
    }
    const target = focusStage.id ? rowActions.current.get(focusStage.id) : addInput.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [busy, focusStage])

  async function perform(
    target: string,
    run: () => ReturnType<StageWrite>,
    focus: (updated: Record<string, Json>) => string,
  ) {
    setFailure(undefined)
    setFocusStage(undefined)
    try {
      const updated = await run()
      if (updated) {
        setFocusStage({ id: focus(updated) })
      }
    } catch (error) {
      setFailure({ target, message: error instanceof Error ? error.message : messages.saveFailed })
    }
  }

  function upload(file: File, stageId?: string) {
    const path = stageId ? `/stages/${stageId}/geometry` : '/stages'
    void perform(
      stageId ?? 'add',
      () => write(path, stageId ? 'PUT' : 'POST', () => encodeRouteFile(file)),
      (updated) => stageId ?? text(templateStages(updated).at(-1)?.id),
    )
  }

  async function remove(stage: Stage, position: number) {
    setMenu(undefined)
    if (
      await confirmAdmin(
        'removeStage',
        copy.removeConfirm
          .replace('{name}', templateStageLabel(stage))
          .replace('{position}', String(position)),
      )
    ) {
      await perform(
        stage.id,
        () => write(`/stages/${stage.id}`, 'DELETE'),
        (updated) => {
          const remaining = templateStages(updated)
          return text(remaining[Math.min(position - 1, remaining.length - 1)]?.id)
        },
      )
    }
  }

  function rowError(stage: Stage) {
    return (
      (failure?.target === stage.id ? failure.message : undefined) ??
      issues[`stages.${stage.id}.geometry`]
    )
  }

  return (
    <Panel dirty={orderDirty}>
      <Stack className={styles.stages}>
        {pending && <OperationStatus label={messages.persistence.processing} />}
        <Stack direction="row" useFlexGap className={styles.overview}>
          <Typography color="text.secondary">
            {total === 1 ? copy.single : copy.count.replace('{count}', String(total))}
          </Typography>
          <EditorActionRow inline>
            <UploadButton
              label={labels.addStage}
              inputRef={addInput}
              variant="contained"
              accept=".gpx"
              disabled={actionsDisabled}
              error={(failure?.target === 'add' ? failure.message : undefined) ?? issues.stages}
              onFiles={([file]) => {
                if (!actionsDisabled) {
                  upload(file)
                }
              }}
            />
          </EditorActionRow>
        </Stack>
        {(restrictions.length > 0 || (editable && dirty) || orderDirty) && (
          <FieldHelp component="div">
            {restrictions.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
            {editable && dirty && <div>{copy.saveDetails}</div>}
            {orderDirty && <div>{copy.saveOrderFirst}</div>}
          </FieldHelp>
        )}
        {total === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {copy.empty}
          </Typography>
        ) : (
          <OrderedTable
            items={entries}
            itemName={templateStageLabel}
            columns={columns}
            render={(stage) => (
              <Typography variant="listingName">{templateStageLabel(stage)}</Typography>
            )}
            reveal={focusStage}
            disabled={orderDisabled}
            busy={busy}
            manual={{
              onSave: (before, order) =>
                writeOrder(
                  before.map(({ id }) => id),
                  order.map(({ id }) => id),
                ),
              onDirtyChange: onOrderDirtyChange,
            }}
            rowDetails={(stage) => {
              const error = rowError(stage)
              return (
                error && (
                  <FieldHelp id={`stage-error-${stage.id}`} error>
                    {error}
                  </FieldHelp>
                )
              )
            }}
            rowActions={(stage, position, move) => (
              <IconButton
                ref={(node) => {
                  if (node) {
                    rowActions.current.set(stage.id, node)
                  } else {
                    rowActions.current.delete(stage.id)
                  }
                }}
                size="small"
                disabled={actionsDisabled}
                aria-label={copy.actions
                  .replace('{position}', String(position))
                  .replace('{name}', templateStageLabel(stage))}
                aria-describedby={rowError(stage) ? `stage-error-${stage.id}` : undefined}
                aria-haspopup="menu"
                aria-expanded={menu?.stage.id === stage.id || undefined}
                onClick={(event: MouseEvent<HTMLButtonElement>) => {
                  setMenu({ stage, anchor: event.currentTarget, position, move })
                }}
              >
                <IconDotsVertical size={18} aria-hidden />
              </IconButton>
            )}
          />
        )}
      </Stack>
      <Menu
        anchorEl={menu?.anchor}
        open={Boolean(menu)}
        onClose={() => {
          setMenu(undefined)
        }}
      >
        <MenuItem
          onClick={() => {
            menu?.move()
            setMenu(undefined)
          }}
        >
          {messages.tags.moveTo}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) {
              uploadStage.current = menu.stage.id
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
              void remove(menu.stage, menu.position)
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
          if (file && uploadStage.current && !actionsDisabled) {
            upload(file, uploadStage.current)
          }
        }}
      />
    </Panel>
  )
}
