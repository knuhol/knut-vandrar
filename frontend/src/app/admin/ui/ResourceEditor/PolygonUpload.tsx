import { useState } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { EditorCheckbox } from '../EditorCheckbox/EditorCheckbox'
import { PendingUploadRow } from '../PendingUploadRow/PendingUploadRow'
import { PendingImageOperation } from '../PendingImageOperation/PendingImageOperation'
import { UploadButton } from '../UploadButton/UploadButton'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { text, type Json } from '@/admin/resources'

const labels = messages.geometry

export function usePolygonUpload(source: Record<string, Json>) {
  const [edit, setEdit] = useState<{ file: File | null; key: string; expected: string }>()
  const [optimize, setOptimize] = useState(false)
  const [failure, setFailure] = useState('')
  function cancel() {
    setEdit(undefined)
    setOptimize(false)
    setFailure('')
  }
  async function stage(file: File | null) {
    if (!file && !(await confirmAdmin('image', labels.removePrompt))) {
      return
    }
    setEdit({ file, key: crypto.randomUUID(), expected: text(source.polygon_revision) || 'none' })
    setFailure('')
  }
  async function save(id: string, draft: boolean) {
    if (!edit) {
      return false
    }
    const query = new URLSearchParams({ expected: edit.expected, draft_only: String(draft) })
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

      return true
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : labels.failed)
      return false
    }
  }

  return {
    edit,
    signature: edit ? edit.key + String(optimize) : '',
    failure,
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
  const replacing = Boolean(saved && edit?.file)

  return (
    <Stack spacing={1}>
      {replacing && (
        <Typography variant="caption">
          {labels.saved} · {labels.active}
        </Typography>
      )}
      <EditorActionRow inline>
        {saved && (
          <Typography noWrap title={saved}>
            {saved}
          </Typography>
        )}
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
      {edit?.file && (
        <>
          <Typography>{saved ? labels.replacement : labels.pending}</Typography>
          <PendingUploadRow
            name={edit.file.name}
            pending={pending}
            removeLabel={messages.cancel}
            onRemove={cancel}
          />
        </>
      )}
      {edit && !edit.file ? (
        <PendingImageOperation
          pending={pending}
          onCancel={cancel}
          label={messages.persistence.selectedRemoval}
        />
      ) : (
        (!saved || edit) && (
          <EditorCheckbox
            label={labels.optimize}
            checked={optimize}
            disabled={disabled}
            onChange={(_, checked) => {
              setOptimize(checked)
            }}
          />
        )
      )}
      {!saved && !edit && (
        <Typography variant="caption" color="text.secondary">
          {labels.help}
        </Typography>
      )}
    </Stack>
  )
}
