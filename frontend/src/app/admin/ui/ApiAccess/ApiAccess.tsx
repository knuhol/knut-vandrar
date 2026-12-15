import { useEffect, useState } from 'react'
import { Alert, Button, Stack, Tab, Tabs, Typography } from '@mui/material'
import { IconChevronDown, IconKey } from '@tabler/icons-react'
import { useEditorRead } from '../useEditorRead'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { AdminDialog } from '../AdminDialog/AdminDialog'
import { ReadError } from '../ReadError'
import { AccessLog } from './AccessLog'
import { CredentialForm } from './CredentialForm'
import { PermissionReference } from './PermissionReference'
import { accessRequest, stamp, type Credential } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const read = (signal: AbortSignal) =>
  accessRequest<Credential[]>('credentials', 'GET', undefined, signal)

function credentialStatus(row: Credential, now: number) {
  if (row.revoked_at) {
    return copy.revoked
  }
  if (row.expires_at && Date.parse(row.expires_at) <= now) {
    return copy.expired
  }

  return copy.active
}

export function ApiAccess() {
  const result = useEditorRead(read)
  useInitialAdminRead({
    pending: result.refreshing && !result.data,
    error: result.error || undefined,
    retry: result.refresh,
  })
  const [tab, setTab] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now())
    }, 60_000)
    return () => {
      window.clearInterval(timer)
    }
  }, [])
  const [filter, setFilter] = useState('')
  const [create, setCreate] = useState(false)
  const [expanded, setExpanded] = useState('')
  const [revoke, setRevoke] = useState<Credential>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function revokeCredential() {
    if (!revoke || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await accessRequest('credentials/' + revoke.id + '/revoke', 'POST')
      setRevoke(undefined)
      result.refresh()
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack spacing={3}>
      <header className={styles.header}>
        <Typography variant="h4" component="h1">
          <IconKey size={22} aria-hidden /> {copy.title}
        </Typography>
        {!tab && (
          <Button
            variant="contained"
            onClick={() => {
              setCreate(true)
            }}
          >
            {copy.create}
          </Button>
        )}
      </header>
      <Tabs
        value={tab}
        onChange={(_, value: number) => {
          setTab(value)
          setFilter('')
        }}
      >
        <Tab label={copy.credentials} />
        <Tab label={copy.log} />
      </Tabs>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {tab === 0 ? (
        <>
          <div>
            {result.data?.map((row) => (
              <section className={styles.card} key={row.id}>
                <button
                  className={styles.summary}
                  type="button"
                  aria-expanded={expanded === row.id}
                  onClick={() => {
                    setExpanded(expanded === row.id ? '' : row.id)
                  }}
                >
                  <span className={styles.identity}>
                    <span className={styles.nameAndStatus}>
                      <strong>{row.name}</strong>
                      <small>{credentialStatus(row, now)}</small>
                    </span>
                    <small>{row.permissions.map((key) => copy[key]).join(' · ')}</small>
                  </span>
                  <span>{expanded === row.id ? copy.hideDetails : copy.viewDetails}</span>
                  <IconChevronDown size={18} aria-hidden />
                </button>
                {expanded === row.id && (
                  <div className={styles.cardBody}>
                    <dl className={styles.details}>
                      {[
                        [copy.created, stamp(row.created_at)],
                        [copy.lastUsed, row.last_used_at ? stamp(row.last_used_at) : copy.never],
                        [copy.expires, row.expires_at ? stamp(row.expires_at) : copy.noExpiry],
                        [copy.id, row.id],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <Button
                      onClick={() => {
                        setFilter(row.id)
                        setTab(1)
                      }}
                    >
                      {copy.viewActivity}
                    </Button>
                    {!row.revoked_at && (
                      <Button
                        color="error"
                        onClick={() => {
                          setError('')
                          setRevoke(row)
                        }}
                      >
                        {copy.revoke}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            ))}
            {result.data?.length === 0 && <p>{copy.noCredentials}</p>}
            <small>{copy.environment}</small>
          </div>
          <PermissionReference />
        </>
      ) : (
        <AccessLog credentials={result.data ?? []} initial={filter} />
      )}
      {create && (
        <CredentialForm
          onClose={() => {
            setCreate(false)
          }}
          onCreated={result.refresh}
        />
      )}
      {revoke && (
        <AdminDialog
          open
          title={copy.revoke}
          onClose={() => {
            if (!busy) {
              setRevoke(undefined)
            }
          }}
          actions={
            <>
              <Button
                disabled={busy}
                onClick={() => {
                  setRevoke(undefined)
                }}
              >
                {copy.cancel}
              </Button>
              <Button color="error" disabled={busy} onClick={() => void revokeCredential()}>
                {copy.revoke}
              </Button>
            </>
          }
        >
          <strong>{revoke.name}</strong>
          <p>{copy.revokeDetail}</p>
          {error && <Alert severity="error">{error}</Alert>}
        </AdminDialog>
      )}
    </Stack>
  )
}
