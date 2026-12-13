import { useCallback, useState } from 'react'
import {
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { IconDotsVertical } from '@tabler/icons-react'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'
import { Panel } from '../EditorPanels/EditorPanels'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { UploadButton } from '../UploadButton/UploadButton'
import { useEditorRead } from '../useEditorRead'
import styles from './TemplatePreparation.module.scss'
import { api } from '@/admin/client'
import { entityIcons } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { encodeRouteFile } from '@/admin/routeUploads'
import type { Json } from '@/admin/resources'

const labels = messages.templatePreparation
export type CanonicalOrientation = 'preserve' | 'reverse'
type Source = 'upload' | 'uploadedRecording' | 'savedRecording' | 'inactive'
type Endpoint = {
  position: number
  start: string | null
  end: string | null
  label: string | null
}
type PreparationPreview = {
  name: string
  filename: string
  total: number
  preserve: Endpoint[]
  reverse: Endpoint[]
  overlapping_recordings?: boolean
}

export function endpointNames(start?: string | null, end?: string | null) {
  return [start, end].filter(Boolean).join(' → ')
}

export function useTemplatePreparation(source: Source, recording?: File, hikeId?: string) {
  const [file, setFile] = useState<File>()
  const [metadata, setMetadata] = useState<File>()
  const [orientation, setOrientation] = useState<CanonicalOrientation | ''>('')
  const [enteredName, setEnteredName] = useState<string>()
  const selectedFile = source === 'uploadedRecording' ? recording : file
  const read = useCallback(
    async (signal: AbortSignal) => {
      const data =
        source === 'savedRecording'
          ? await api(
              `hike-imports/${encodeURIComponent(hikeId ?? '')}/recording-template-preview`,
              'GET',
              undefined,
              signal,
            )
          : await api(
              'hike-imports/template-preview',
              'POST',
              {
                recording: source === 'uploadedRecording',
                file: selectedFile
                  ? {
                      ...(await encodeRouteFile(selectedFile)),
                      ...(metadata && { metadata: await metadata.text() }),
                    }
                  : null,
              },
              signal,
            )
      return { selectedFile, metadata, source, data: data as unknown as PreparationPreview }
    },
    [hikeId, metadata, selectedFile, source],
  )
  const result = useEditorRead(
    source !== 'inactive' && (source === 'savedRecording' || selectedFile) ? read : undefined,
  )
  const preview =
    result.data?.selectedFile === selectedFile &&
    result.data?.metadata === metadata &&
    result.data?.source === source
      ? result.data.data
      : undefined
  const name = enteredName ?? preview?.name ?? ''

  function chooseFile(next?: File) {
    setFile(next)
    setMetadata(undefined)
    setOrientation('')
  }

  function reset() {
    chooseFile()
    setEnteredName(undefined)
  }

  function selectMetadata(next?: File) {
    setMetadata(next)
    setOrientation('')
  }

  async function encode(): Promise<Json> {
    return file
      ? { ...(await encodeRouteFile(file)), ...(metadata && { metadata: await metadata.text() }) }
      : null
  }

  function validate(): Record<string, string> {
    if (source !== 'savedRecording' && !selectedFile) {
      return { file: labels.chooseFile }
    }
    if (!preview) {
      return { file: result.error || labels.waiting }
    }
    if (!orientation) {
      return { orientation: labels.required }
    }
    if (!name.trim()) {
      return { template_name: labels.nameRequired }
    }

    return {}
  }

  return {
    source,
    file,
    metadata,
    name,
    orientation,
    preview,
    error: result.error || undefined,
    stages: preview?.[orientation || 'preserve'],
    chooseFile,
    selectMetadata,
    setOrientation,
    setName: setEnteredName,
    reset,
    encode,
    validate,
  }
}

export function TemplatePreparation({
  preparation,
  disabled,
  issues,
  onChange,
  showName = true,
}: {
  preparation: ReturnType<typeof useTemplatePreparation>
  disabled: boolean
  issues: Record<string, string>
  onChange: (scopeChanged: boolean) => void
  showName?: boolean
}) {
  const { source, file, metadata, orientation, preview, stages } = preparation
  const omitted = preview && Math.max(0, preview.total - 2)
  const summary = (stages ?? []).filter(
    (_, index, rows) => index === 0 || index === rows.length - 1,
  )
  function apply(change: () => void, scopeChanged = true) {
    change()
    onChange(scopeChanged)
  }

  return (
    <Panel
      title={labels.title}
      icon={entityIcons.trackCollection}
      entity="trackCollection"
      formWidth="wide"
    >
      {source === 'upload' && (
        <Stack className={styles.preparation}>
          <UploadButton
            field="file"
            label={labels.upload}
            accept=".gpx,.zip"
            disabled={disabled}
            error={issues.file || issues.planning || preparation.error || undefined}
            onFiles={([file]) => {
              apply(() => {
                preparation.chooseFile(file)
              })
            }}
          />
          {file?.name.toLowerCase().endsWith('.gpx') && (
            <UploadButton
              label={labels.metadata}
              accept=".json,application/json"
              disabled={disabled}
              onFiles={([file]) => {
                apply(() => {
                  preparation.selectMetadata(file)
                })
              }}
            >
              {metadata && (
                <Stack direction="row" className={styles.metadata}>
                  <FieldHelp>{metadata.name}</FieldHelp>
                  <Button
                    size="small"
                    disabled={disabled}
                    onClick={() => {
                      apply(() => {
                        preparation.selectMetadata()
                      })
                    }}
                  >
                    {messages.hikeImport.remove}
                  </Button>
                </Stack>
              )}
            </UploadButton>
          )}
        </Stack>
      )}
      {!preview && source !== 'upload' && (issues.file || preparation.error) && (
        <FieldHelp error>{issues.file || preparation.error}</FieldHelp>
      )}
      {preview && (
        <>
          <Stack direction="row" className={styles.orientation}>
            <FieldHelp>
              {preview.filename} ·{' '}
              {preview.total === 1
                ? messages.hikeImport.gpxFile
                : messages.hikeImport.gpxFiles.replace('{count}', String(preview.total))}
            </FieldHelp>
            {source === 'upload' && (
              <Button
                size="small"
                disabled={disabled}
                onClick={() => {
                  apply(() => {
                    preparation.chooseFile()
                  })
                }}
              >
                {messages.hikeImport.remove}
              </Button>
            )}
          </Stack>
          {showName && (
            <EditorFieldRow>
              <TextField
                label={messages.trackCollections.templateName}
                required
                disabled={disabled}
                data-field="template_name"
                value={preparation.name}
                error={Boolean(issues.template_name || issues.name)}
                helperText={issues.template_name || issues.name}
                onChange={(event) => {
                  preparation.setName(event.target.value)
                  onChange(false)
                }}
                slotProps={{ htmlInput: { maxLength: 300 } }}
              />
            </EditorFieldRow>
          )}
          <FormControl
            required
            disabled={disabled}
            data-field="orientation"
            error={Boolean(issues.orientation)}
          >
            <FormLabel>{labels.orientation}</FormLabel>
            <RadioGroup
              aria-label={labels.orientation}
              aria-required
              value={orientation}
              onChange={(_, selected) => {
                apply(() => {
                  preparation.setOrientation(selected === 'reverse' ? 'reverse' : 'preserve')
                })
              }}
            >
              {(['preserve', 'reverse'] as const).map((choice) => {
                const rows = preview[choice]
                const endpoints = endpointNames(rows[0]?.start, rows.at(-1)?.end)

                return (
                  <FormControlLabel
                    key={choice}
                    value={choice}
                    control={<Radio />}
                    label={
                      <Stack className={styles.stage}>
                        <Typography>{labels[choice]}</Typography>
                        {endpoints && <FieldHelp>{endpoints}</FieldHelp>}
                      </Stack>
                    }
                  />
                )
              })}
            </RadioGroup>
            {!orientation && (
              <FieldHelp error={Boolean(issues.orientation)}>{labels.required}</FieldHelp>
            )}
          </FormControl>
          <Stack
            className={styles.stages}
            component="section"
            aria-label={orientation ? labels.canonical : labels.imported}
          >
            {preview.overlapping_recordings && (
              <FieldHelp>{messages.hikeImport.overlappingRecordings}</FieldHelp>
            )}
            <Typography variant="subtitle2">
              {orientation ? labels.canonical : labels.imported}
            </Typography>
            {summary.map((row, index) => (
              <Stack key={row.position} className={styles.stageRow}>
                {index === 1 && Boolean(omitted) && (
                  <Stack direction="row" className={styles.stageDetails}>
                    <IconDotsVertical size={18} aria-hidden />
                    <FieldHelp>
                      {labels.omitted
                        .replace('{count}', String(omitted))
                        .replace('{total}', String(preview.total))}
                    </FieldHelp>
                  </Stack>
                )}
                <Typography variant="body2">
                  {String(row.position)}. {endpointNames(row.start, row.end) || labels.missing}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </>
      )}
    </Panel>
  )
}
