import { useRef, useState } from 'react'
import { Alert, Button, Checkbox, FormControlLabel, Stack, TextField } from '@mui/material'
import { AdminDialog } from '../AdminDialog/AdminDialog'
import { accessRequest, changeGrant, grantKeys, localBoundary, type Grant } from './access'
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
  const [issuer, setIssuer] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopyStatus(label)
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
      const result = await accessRequest<{ token: string; issuer: string }>('credentials', 'POST', {
        name: name.trim(),
        permissions,
        expires_at: date ? localBoundary(date, true) : null,
      })
      setIssuer(result.issuer)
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
        actions={<Button onClick={onClose}>{copy.done}</Button>}
      >
        <p>{copy.tokenHelp}</p>
        {[
          [copy.secret, token, copy.copyToken, copy.tokenCopied],
          [copy.issuer, issuer, copy.copyIssuer, copy.issuerCopied],
        ].map(([label, value, action, success]) => (
          <div className={styles.reveal} key={label}>
            <strong>{label}</strong>
            <code>{value}</code>
            <Button onClick={() => void copyValue(value, success)}>{action}</Button>
          </div>
        ))}
        <span role="status">{copyStatus}</span>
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
          <Button disabled={busy} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button
            variant="contained"
            disabled={busy || !name.trim() || permissions.length === 0}
            onClick={() => void create()}
          >
            {copy.create}
          </Button>
        </>
      }
    >
      <Stack spacing={2}>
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
        <fieldset>
          <legend>{copy.permissions}</legend>
          {grantKeys.map((key) => (
            <div key={key}>
              <FormControlLabel
                label={copy[key]}
                control={
                  <Checkbox
                    slotProps={{
                      input: {
                        'aria-describedby': key === 'read_hikes' ? 'read-prerequisite' : undefined,
                      },
                    }}
                    checked={permissions.includes(key)}
                    disabled={
                      busy ||
                      (key === 'read_hikes' && permissions.some((item) => item !== 'read_hikes'))
                    }
                    onChange={(_, checked) => {
                      setPermissions((current) => changeGrant(current, key, checked))
                    }}
                  />
                }
              />
              {key === 'read_hikes' && <small id="read-prerequisite">{copy.readNote}</small>}
            </div>
          ))}
        </fieldset>
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </AdminDialog>
  )
}
