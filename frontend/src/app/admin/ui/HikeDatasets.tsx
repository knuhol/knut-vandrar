'use client'

import { useCallback, useRef, useState } from 'react'
import { Button } from '@mui/material'

import { AdminMessage } from './AdminMessage'
import { EditorActionRow } from './EditorActions'
import { Panel } from './EditorPanels'
import { FieldHelp } from './FieldHelp'
import { ReadError } from './ReadError'
import { RouteFileUpload } from './RouteFileUpload'
import { UploadGroups } from './UploadButton'
import { useEditorRead } from './useEditorRead'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { record, type Json } from '@/admin/resources'
import { encodeRouteFile } from '@/admin/routeUploads'

const labels = messages.hikeImport
const roles = ['recorded', 'mapshare'] as const
type Role = (typeof roles)[number]
type Pending = Partial<Record<Role, File | null>>

export function useHikeDatasets(id: string | undefined, revision: string) {
  const read = useCallback(
    async (signal: AbortSignal) =>
      id ? record(await api(`hike-imports/${id}/datasets`, 'GET', undefined, signal)) : {},
    [id],
  )
  const saved = useEditorRead(id ? read : undefined)
  const [pending, setPending] = useState<{ files: Pending; key: string; expected: string }>()
  const [outcomes, setOutcomes] = useState<Record<string, Json>>({})
  const attempt = useRef<{ signature: string; body: Record<string, Json> } | null>(null)
  function stage(role: Role, file?: File | null) {
    attempt.current = null
    setOutcomes({})
    setPending((previous) => {
      const files = { ...previous?.files }
      if (file === undefined) {
        delete files[role]
      } else {
        files[role] = file
      }
      return Object.keys(files).length > 0
        ? { files, key: crypto.randomUUID(), expected: previous?.expected ?? revision }
        : undefined
    })
  }
  async function prepare(sectionFields: unknown): Promise<Record<string, Json> | undefined> {
    if (!pending) {
      return
    }
    const signature = JSON.stringify([pending.key, sectionFields])
    if (attempt.current?.signature === signature) {
      return attempt.current.body
    }
    const changed = pending.expected !== revision
    const confirmations = roles.flatMap((role) => {
      const file = pending.files[role]
      return file !== undefined && saved.data?.[role] === true
        ? [
            labels[file === null ? 'removeSource' : 'replaceSource'].replace(
              '{source}',
              labels[role],
            ),
          ]
        : []
    })
    if (changed) {
      confirmations.unshift(labels.datasetsChanged)
    }
    if (confirmations.length > 0 && !(await confirmAdmin('replace', confirmations.join('\n')))) {
      return
    }
    const files = Object.fromEntries(
      await Promise.all(
        Object.entries(pending.files).map(
          async ([role, file]) => [role, file ? await encodeRouteFile(file) : null] as const,
        ),
      ),
    )
    const body: Record<string, Json> = {
      request_id: crypto.randomUUID(),
      expected: revision,
      ...files,
    }
    attempt.current = { signature, body }
    return body
  }
  function accept(result?: Json) {
    setOutcomes(record(result))
    // Keep presence flags accurate immediately while the canonical dataset read refreshes.
    saved.acknowledge((previous) => ({
      ...previous,
      ...Object.fromEntries(
        Object.entries(pending?.files ?? {}).map(([role, file]) => [role, file !== null]),
      ),
    }))
    setPending(undefined)
    attempt.current = null
  }
  function rejectStale() {
    attempt.current = null
    saved.refresh()
  }
  return {
    saved,
    outcomes,
    files: pending?.files ?? {},
    key: pending?.key ?? '',
    prepare,
    accept,
    stage,
    rejectStale,
  }
}

export function HikeDatasets({
  datasets,
  disabled,
  ongoing,
  issues = [],
}: {
  datasets: ReturnType<typeof useHikeDatasets>
  disabled: boolean
  ongoing: boolean
  issues?: { path: string[]; message: string }[]
}) {
  return (
    <UploadGroups>
      {ongoing && <AdminMessage severity="info" message={labels.noSourcesOngoing} />}
      {datasets.saved.error && (
        <ReadError message={datasets.saved.error} retry={datasets.saved.refresh} />
      )}
      {roles.map((role) => {
        const file = datasets.files[role]
        const outcome = record(datasets.outcomes[role])
        const locked = role === 'mapshare' && datasets.saved.data?.mapshare_locked === true
        return (
          <Panel
            key={role}
            title={role === 'recorded' ? labels.actualRoute : messages.garmin.title}
            entity={role === 'recorded' ? 'hike' : 'garmin'}
            dirty={file !== undefined}
          >
            <RouteFileUpload
              source={role}
              file={file ?? undefined}
              error={
                file === undefined
                  ? undefined
                  : issues.find((issue) => issue.path.includes(role))?.message
              }
              disabled={disabled || ongoing || locked || !datasets.saved.data}
              onChange={(next) => {
                datasets.stage(role, next)
              }}
            />
            {locked && <FieldHelp>{labels.lockedKml}</FieldHelp>}
            {typeof outcome.points === 'number' && (
              <FieldHelp>
                {outcome.removed
                  ? labels.datasetRemoved
                  : labels.datasetOutcome
                      .replace('{applied}', String(outcome.points))
                      .replace(
                        '{duplicates}',
                        String(typeof outcome.duplicates === 'number' ? outcome.duplicates : 0),
                      )
                      .replace(
                        '{excluded}',
                        String(typeof outcome.excluded === 'number' ? outcome.excluded : 0),
                      )}
              </FieldHelp>
            )}
            {datasets.saved.data?.[role] === true && !file && (
              <EditorActionRow>
                {file === null && <FieldHelp>{labels.pendingRemoval}</FieldHelp>}
                <Button
                  disabled={disabled || ongoing}
                  onClick={() => {
                    datasets.stage(role, file === null ? undefined : null)
                  }}
                >
                  {file === null ? labels.undoRemoval : labels.removeDataset}
                </Button>
              </EditorActionRow>
            )}
          </Panel>
        )
      })}
    </UploadGroups>
  )
}
