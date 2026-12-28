import { useRef, useState } from 'react'
import { Button, FormControl, FormLabel, Typography, Stack, TextField } from '@mui/material'
import { EditorCheckbox } from '../EditorCheckbox/EditorCheckbox'
import { EditorFieldGrid } from '../EditorFieldRow/EditorFieldRow'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { AdminMessage } from '../AdminMessage/AdminMessage'
import { AdminDialog } from '../AdminDialog/AdminDialog'
import { accessRequest, changeGrant, grantGroups, localBoundary, type Grant } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess

export function CredentialForm({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [permissions, setPermissions] = useState<Grant[]>([])
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  async function copyToken() {
    try {
      await navigator.clipboard.writeText(token)
      setCopyStatus(copy.tokenCopied)
    } catch {
      setCopyStatus(copy.copyManually)
    }
  }
  const sending = useRef(false)
  async function create() {
    if (sending.current || !name.trim() || permissions.length === 0) {
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await accessRequest<{ token: string }>('credentials', 'POST', {
        name: name.trim(),
        permissions,
        expires_at: date ? localBoundary(date, true) : null,
      })
      setToken(result.token)
      onCreated()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : copy.failed)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  if (token) {
    return (
      <AdminDialog
        open
        onClose={onClose}
        title={copy.tokenTitle}
        actions={
          <Button variant="contained" onClick={onClose}>
            {copy.done}
          </Button>
        }
      >
        <Typography variant="body2">{copy.tokenHelp}</Typography>
        <div className={styles.reveal}>
          <Typography variant="subtitle2">{copy.secret}</Typography>
          <code>{token}</code>
          <Button onClick={() => void copyToken()}>{copy.copyToken}</Button>
        </div>
        <Typography variant="body2" role="status">
          {copyStatus}
        </Typography>
      </AdminDialog>
    )
  }

  return (
    <AdminDialog
      open
      onClose={() => {
        if (!busy) {
          onClose()
        }
      }}
      title={copy.create}
      actions={
        <>
          <Button
            variant="contained"
            disabled={busy || !name.trim() || permissions.length === 0}
            onClick={() => void create()}
          >
            {copy.create}
          </Button>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={onClose}>
            {copy.cancel}
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
        <EditorFieldGrid>
          <TextField
            label={copy.name}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
            }}
            slotProps={{ htmlInput: { maxLength: 100 } }}
          />
          <TextField
            type="date"
            label={copy.until}
            value={date}
            onChange={(event) => {
              setDate(event.target.value)
            }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </EditorFieldGrid>
        <FormControl component="fieldset">
          <FormLabel component="legend">{copy.permissions}</FormLabel>
          {Object.values(grantGroups).map((grants) => {
            const [read, draft, published] = grants
            const requiresRead = permissions.includes(draft) || permissions.includes(published)

            return grants.map((key) => (
              <div key={key}>
                <EditorCheckbox
                  label={copy[key]}
                  slotProps={{ input: { 'aria-describedby': key + '-note' } }}
                  checked={permissions.includes(key)}
                  disabled={busy || (key === read && requiresRead)}
                  onChange={(_, checked) => {
                    setPermissions((current) => changeGrant(current, key, checked))
                  }}
                />
                <div className={styles.grantNote}>
                  <FieldHelp id={key + '-note'}>{copy.grantNotes[key]}</FieldHelp>
                </div>
              </div>
            ))
          })}
          <FieldHelp>{copy.ownerPublication}</FieldHelp>
        </FormControl>
        <Typography variant="body2" color="text.secondary">
          {copy.once}
        </Typography>
        {error && <AdminMessage severity="error" message={error} />}
      </Stack>
    </AdminDialog>
  )
}
