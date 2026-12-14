'use client'

import { useCallback, useRef, useState } from 'react'
import { Button } from '@mui/material'

import { AdminMessage } from './AdminMessage/AdminMessage'
import { EditorActionRow } from './EditorActions/EditorActions'
import { PanelStack } from './EditorPanels/EditorPanels'
import { FieldHelp } from './FieldHelp/FieldHelp'
import { ReadError } from './ReadError'
import {
  ActualRoutePanels,
  actualRouteRoles,
  RouteFileUpload,
  type ActualRouteRole,
} from './RouteFileUpload/RouteFileUpload'
import { useEditorRead } from './useEditorRead'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { record, type Json } from '@/admin/resources'
import { encodeRouteFile } from '@/admin/routeUploads'

const labels = messages.hikeImport
type Pending = Partial<Record<ActualRouteRole, File | null>>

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
  function stage(role: ActualRouteRole, file?: File | null) {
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
  function editSignature(sectionFields: unknown) {
    return JSON.stringify([pending?.key, revision, sectionFields])
  }
  async function confirm(sectionFields: unknown) {
    if (!pending || attempt.current?.signature === editSignature(sectionFields)) {
      return true
    }
    const changed = pending.expected !== revision
    const confirmations = actualRouteRoles.flatMap((role) => {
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

    return confirmations.length === 0 || (await confirmAdmin('replace', confirmations.join('\n')))
  }
  async function prepare(sectionFields: unknown): Promise<Record<string, Json> | undefined> {
    if (!pending) {
      return
    }
    const signature = editSignature(sectionFields)
    if (attempt.current?.signature === signature) {
      return attempt.current.body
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
        Object.entries(pending?.files ?? {}).flatMap(([role, file]) => [
          [role, file !== null],
          [role + '_original', file !== null],
        ]),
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
    hasDatasets: actualRouteRoles.some((role) => {
      const file = pending?.files[role]
      return file === undefined ? saved.data?.[role] === true : file !== null
    }),
    originalRoles: actualRouteRoles.filter((role) => {
      const file = pending?.files[role]
      return file === undefined ? saved.data?.[role + '_original'] === true : file !== null
    }),
    outcomes,
    files: pending?.files ?? {},
    key: pending?.key ?? '',
    confirm,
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
    <PanelStack>
      {ongoing && <AdminMessage severity="info" message={labels.noSourcesOngoing} />}
      {datasets.saved.error && (
        <ReadError message={datasets.saved.error} retry={datasets.saved.refresh} />
      )}
      <ActualRoutePanels
        dirty={(role) => datasets.files[role] !== undefined}
        renderSource={(role) => {
          const file = datasets.files[role]
          const outcome = record(datasets.outcomes[role])
          const locked = role === 'mapshare' && datasets.saved.data?.mapshare_locked === true

          return (
            <>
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
              {datasets.saved.data?.[role] === true &&
                datasets.saved.data[role + '_original'] === false &&
                !file && <FieldHelp>{labels.legacyTrackingEvidence}</FieldHelp>}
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
            </>
          )
        }}
      />
    </PanelStack>
  )
}
