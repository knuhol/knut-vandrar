import { useEffect, useState } from 'react'
import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { AdminMessage } from '../ui/AdminMessage'
import { DeveloperPanel } from '../ui/DeveloperPanel'
import { EditorActionRow } from '../ui/EditorActions'
import { ReadError } from '../ui/ReadError'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import type { ReplaySource } from '@/hiking/replay'

const labels = messages.developer
const path = 'admin/replay/sources'

export function DevelopmentTools() {
  const [sources, setSources] = useState<ReplaySource[]>()
  const [selected, setSelected] = useState('')
  const [created, setCreated] = useState<ReplaySource>()
  const [pending, setPending] = useState(false)
  const [readError, setReadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      try {
        const result = (await api(path, 'GET', undefined, controller.signal)) as ReplaySource[]
        if (!controller.signal.aborted) {
          setSources(result)
          setReadError('')
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setReadError(error instanceof Error ? error.message : messages.field.error)
        }
      }
    }
    void read()
    return () => {
      controller.abort()
    }
  }, [retry])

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
        {readError && (
          <ReadError
            message={readError}
            retry={() => {
              setRetry((value) => value + 1)
            }}
          />
        )}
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
              sx={{ maxWidth: '30rem' }}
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
                sx={{ color: 'var(--developer-accent)', borderColor: 'currentColor' }}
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
          <AdminMessage severity="success" message={`${labels.created} ${created.title}`}>
            <EditorActionRow inline>
              <Button href={adminHref('field')} variant="outlined">
                {labels.viewField}
              </Button>
            </EditorActionRow>
          </AdminMessage>
        )}
      </DeveloperPanel>
    </Stack>
  )
}
