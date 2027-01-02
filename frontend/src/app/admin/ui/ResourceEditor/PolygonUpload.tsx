import { useState } from 'react'
import { Button, Divider, Stack, Typography } from '@mui/material'
import { IconFileCode } from '@tabler/icons-react'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { EditorCheckbox } from '../EditorCheckbox/EditorCheckbox'
import { PendingUploadRow, UploadFilename } from '../PendingUploadRow/PendingUploadRow'
import { PendingImageOperation } from '../PendingImageOperation/PendingImageOperation'
import { UploadButton } from '../UploadButton/UploadButton'
import styles from './PolygonUpload.module.scss'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { record, text, type Json } from '@/admin/resources'

const labels = messages.geometry

export function usePolygonUpload(
  source: Record<string, Json>,
  updateBoundary: (filename: Json, revision: Json) => void,
  refresh?: () => void,
) {
  const [edit, setEdit] = useState<{ file: File | null; key: string; expected: string }>()
  const [optimize, setOptimize] = useState(false)
  const [failure, setFailure] = useState('')
  const [conflict, setConflict] = useState(false)
  function cancel() {
    setConflict(false)
    setEdit(undefined)
    setOptimize(false)
    setFailure('')
  }
  async function stage(file: File | null) {
    if (!file && !(await confirmAdmin('polygon', labels.removePrompt))) {
      return
    }
    setEdit({ file, key: crypto.randomUUID(), expected: text(source.polygon_revision) || 'none' })
    setFailure(conflict ? labels.conflict : '')
  }
  async function save(id: string, draft: boolean, explicit: boolean) {
    if (!edit || (!draft && !explicit)) {
      return
    }
    if (conflict && (!explicit || !(await confirmAdmin('conflict', labels.confirmConflict)))) {
      return
    }
    const expected = conflict ? text(source.polygon_revision) || 'none' : edit.expected
    const query = new URLSearchParams({ expected, draft_only: String(draft) })
    if (edit.file) {
      query.set('filename', edit.file.name)
      query.set('optimize', String(optimize))
    }
    setFailure('')
    try {
      await api(
        `locations/${id}/polygon?${query.toString()}`,
        edit.file ? 'PUT' : 'DELETE',
        edit.file ?? undefined,
      )
      cancel()
      refresh?.()
    } catch (error) {
      const detail = error instanceof ApiError ? record(error.detail) : {}
      if (error instanceof ApiError && error.status === 412 && detail.code === 'context_changed') {
        setFailure(error.message)
        refresh?.()
      } else if (
        error instanceof ApiError &&
        error.status === 412 &&
        detail.code === 'polygon_changed'
      ) {
        updateBoundary(detail.polygon_filename, detail.polygon_revision)
        setConflict(true)
        setFailure(labels.conflict)
      } else if (
        error instanceof ApiError &&
        error.status === 422 &&
        edit.file &&
        !source.polygon_filename
      ) {
        setFailure(labels.invalid)
      } else if (
        error instanceof ApiError &&
        ((error.status >= 400 && error.status < 500 && error.status !== 422) || !edit.file)
      ) {
        setFailure(error.message)
      } else {
        setFailure(source.polygon_filename ? labels.replaceFailed : labels.failed)
      }
    }
  }

  return {
    edit,
    signature: edit ? edit.key + String(optimize) : '',
    invalid: failure === labels.invalid,
    failure: failure === labels.invalid ? '' : failure,
    saved: text(source.polygon_filename),
    save,
    stage,
    cancel,
    optimize,
    setOptimize,
  }
}

export function PolygonUpload({
  polygon,
  disabled,
  pending,
}: {
  polygon: ReturnType<typeof usePolygonUpload>
  disabled: boolean
  pending: boolean
}) {
  const { edit, saved, stage, cancel, optimize, setOptimize } = polygon
  const file = edit?.file
  const checkbox = (
    <EditorCheckbox
      label={labels.optimize}
      checked={optimize}
      disabled={disabled}
      onChange={(_, checked) => {
        setOptimize(checked)
      }}
    />
  )

  return (
    <Stack spacing={1.5}>
      <Stack spacing={0.5}>
        {saved && file && (
          <Stack direction="row" useFlexGap className={styles.labels}>
            <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 'medium' }}>
              {labels.saved}
            </Typography>
            <Typography variant="caption" color="textSecondary">
              {labels.active}
            </Typography>
          </Stack>
        )}
        <EditorActionRow inline>
          {saved && (
            <div className={styles.saved}>
              <IconFileCode size={18} aria-hidden />
              <UploadFilename name={saved} />
            </div>
          )}
          <EditorActionRow inline>
            <UploadButton
              label={saved ? labels.replace : labels.upload}
              accept=".geojson,.json,application/geo+json,application/json"
              disabled={disabled}
              onFiles={([file]) => void stage(file)}
            />
            {saved && (
              <Button variant="outlined" disabled={disabled} onClick={() => void stage(null)}>
                {labels.remove}
              </Button>
            )}
          </EditorActionRow>
        </EditorActionRow>
        {!edit && checkbox}
        {!saved && !edit && (
          <Typography variant="caption" color="textSecondary">
            {labels.help}
          </Typography>
        )}
      </Stack>
      {saved && file && <Divider />}
      {file && (
        <Stack spacing={0.5}>
          <Typography variant="caption" color="textSecondary" sx={{ fontWeight: 'medium' }}>
            {saved ? labels.replacement : labels.pending}
          </Typography>
          <PendingUploadRow
            compact
            name={file.name}
            error={polygon.invalid ? labels.invalid : undefined}
            pending={pending}
            removeLabel={messages.cancel}
            onRemove={cancel}
          />
          {checkbox}
        </Stack>
      )}
      {edit && !file && (
        <PendingImageOperation pending={pending} onCancel={cancel} label={labels.removing} />
      )}
    </Stack>
  )
}
