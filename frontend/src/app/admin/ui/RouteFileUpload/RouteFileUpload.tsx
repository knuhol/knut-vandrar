import { useCallback, type ReactNode } from 'react'
import { Button, Stack } from '@mui/material'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { Panel, Panels } from '../EditorPanels/EditorPanels'
import { UploadButton } from '../UploadButton/UploadButton'
import { useEditorRead } from '../useEditorRead'
import styles from './RouteFileUpload.module.scss'
import { api } from '@/admin/client'
import { encodeRouteFile } from '@/admin/routeUploads'
import { routeFileSizeError } from '@/admin/uploads'
import { record, text } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

const labels = messages.hikeImport
export type RouteUploadRole = 'planning' | 'recorded' | 'mapshare'

export const actualRouteRoles = ['recorded', 'mapshare'] as const
export type ActualRouteRole = (typeof actualRouteRoles)[number]

export function ActualRoutePanels({
  renderSource,
  dirty,
}: {
  renderSource: (source: ActualRouteRole) => ReactNode
  dirty?: (source: ActualRouteRole) => boolean
}) {
  return (
    <Panels formWidths={['standard', 'standard']}>
      {actualRouteRoles.map((source) => (
        <Panel
          key={source}
          title={source === 'recorded' ? labels.actualRoute : messages.garmin.title}
          entity={source === 'recorded' ? 'hike' : 'garmin'}
          dirty={dirty?.(source)}
        >
          {renderSource(source)}
        </Panel>
      ))}
    </Panels>
  )
}

export function RouteFileUpload({
  source,
  file,
  onChange,
  disabled,
  error,
  help = labels.sourceHelp[source],
  required = false,
  label = labels[source],
  showPreview = true,
}: {
  source: RouteUploadRole
  file?: File
  onChange: (file?: File) => void
  disabled: boolean
  error?: string
  help?: string
  required?: boolean
  label?: string
  showPreview?: boolean
}) {
  const read = useCallback(
    async (signal: AbortSignal) =>
      file
        ? record(
            await api(
              `hike-imports/preview/${source}`,
              'POST',
              await encodeRouteFile(file),
              signal,
            ),
          )
        : undefined,
    [file, source],
  )
  const sizeError = file && routeFileSizeError(file)
  const preview = useEditorRead(file && showPreview && !sizeError ? read : undefined)
  const parts =
    file?.name.toLowerCase().endsWith('.zip') && Array.isArray(preview.data?.parts)
      ? preview.data.parts.map((part) => text(part))
      : []
  const showOverview = source !== 'recorded' || parts.length < 2
  const title = showOverview && text(preview.data?.title)
  const first = showOverview && text(preview.data?.first)
  const last = text(preview.data?.last)

  return (
    <UploadButton
      field={source}
      label={label}
      help={help}
      required={required}
      error={sizeError || error || preview.error || undefined}
      accept={source === 'mapshare' ? '.kml' : '.gpx,.zip'}
      disabled={disabled}
      onFiles={([file]) => {
        onChange(file)
      }}
    >
      {file && (
        <Stack direction="row" useFlexGap className={styles.status}>
          <FieldHelp component="div">
            {showPreview && file.name}
            {parts.length > 0
              ? ' · ' +
                (parts.length === 1
                  ? labels.gpxFile
                  : labels.gpxFiles.replace('{count}', String(parts.length)))
              : typeof preview.data?.point_count === 'number' &&
                ' · ' + labels.previewPoints.replace('{count}', String(preview.data.point_count))}
          </FieldHelp>
          <Button
            size="small"
            disabled={disabled}
            onClick={() => {
              onChange()
            }}
          >
            {labels.remove}
          </Button>
        </Stack>
      )}
      {parts.length > 0 && (
        <FieldHelp component="ol" aria-label={labels.reviewOrder}>
          {parts.map((part) => (
            <li key={part}>{part}</li>
          ))}
        </FieldHelp>
      )}
      {preview.data?.overlapping_recordings === true && (
        <FieldHelp>{labels.overlappingRecordings}</FieldHelp>
      )}
      {title && <FieldHelp>{title}</FieldHelp>}
      {first && (
        <FieldHelp>
          <time dateTime={first}>{first}</time>
          {last && last !== first && (
            <>
              {' '}
              → <time dateTime={last}>{last}</time>
            </>
          )}
        </FieldHelp>
      )}
    </UploadButton>
  )
}
