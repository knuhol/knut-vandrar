import { useState } from 'react'
import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { AdminMessage } from '../../ui/AdminMessage/AdminMessage'
import { DeveloperPanel } from '../../ui/DeveloperPanel/DeveloperPanel'
import { EditorActionRow } from '../../ui/EditorActions/EditorActions'
import { useInitialAdminRead } from '../../ui/AdminPage/AdminPage'
import { useEditorRead } from '../../ui/useEditorRead'
import { ReadError } from '../../ui/ReadError'
import styles from './DevelopmentTools.module.scss'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import type { ReplaySource } from '@/hiking/replay'

const labels = messages.developer
const path = 'admin/replay/sources'

async function readSources(signal: AbortSignal) {
  return (await api(path, 'GET', undefined, signal)) as ReplaySource[]
}

export function DevelopmentTools() {
  const { data: sources, error: readError, refresh } = useEditorRead(readSources)
  const [selected, setSelected] = useState('')
  const [created, setCreated] = useState<ReplaySource>()
  const [pending, setPending] = useState(false)
  const [saveError, setSaveError] = useState('')
  useInitialAdminRead({ pending: !sources && !readError, error: readError, retry: refresh })

  async function create() {
    const source = sources?.find(({ id }) => id === selected)
    if (
      !source ||
      !(await confirmAdmin('duplicateReplay', labels.confirmation.replace('{name}', source.title)))
    ) {
      return
    }
    setPending(true)
    setSaveError('')
    try {
      setCreated((await api(`${path}/${source.id}`, 'POST')) as ReplaySource)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : messages.garmin.saveFailed)
    } finally {
      setPending(false)
    }
  }

  return (
    <Stack spacing={2}>
      <Typography component="h1" variant="h5">
        {labels.title}
      </Typography>
      <DeveloperPanel title={labels.duplicateTitle}>
        {readError && <ReadError message={readError} retry={refresh} />}
        {sources?.length === 0 && <Typography>{labels.empty}</Typography>}
        {Boolean(sources?.length) && (
          <>
            <TextField
              select
              label={labels.source}
              value={selected}
              onChange={(event) => {
                setSelected(event.target.value)
              }}
              disabled={pending}
              className={styles.sources}
            >
              {sources?.map(({ id, title }) => (
                <MenuItem key={id} value={id}>
                  {title}
                </MenuItem>
              ))}
            </TextField>
            <EditorActionRow inline>
              <Button
                variant="outlined"
                className={styles.create}
                disabled={!selected || pending}
                onClick={() => void create()}
              >
                {labels.create}
              </Button>
            </EditorActionRow>
          </>
        )}
        {saveError && <AdminMessage severity="error" message={saveError} />}
        {created && (
          <AdminMessage severity="success" message={`${labels.created} ${created.title}`} />
        )}
      </DeveloperPanel>
    </Stack>
  )
}
