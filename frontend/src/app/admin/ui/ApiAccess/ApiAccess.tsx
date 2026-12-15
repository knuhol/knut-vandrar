import { useEffect, useState } from 'react'
import { Button, Chip, Stack, Tab, Tabs, Typography } from '@mui/material'
import { EditorReadOnlyFields } from '../EditorFieldRow/EditorFieldRow'
import { EditorSection } from '../EditorSection/EditorSection'
import { EditorSections, EditorSectionList } from '../EditorSections/EditorSections'
import { EntityAction, EntityActions } from '../EditorActions/EditorActions'
import { ResourceListHeader } from '../ResourceListHeader/ResourceListHeader'
import { useEditorRead } from '../useEditorRead'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'
import { AccessLogOptions, useAccessLogOptions } from './AccessLogOptions'
import { AccessLog } from './AccessLog'
import { CredentialForm } from './CredentialForm'
import { PermissionLabel, PermissionReference } from './PermissionReference'
import { accessRequest, grantKeys, stamp, type Credential } from './access'
import styles from './ApiAccess.module.scss'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const statusColors = { active: 'success', expired: 'warning', revoked: 'default' } as const
const read = (signal: AbortSignal) =>
  accessRequest<Credential[]>('credentials', 'GET', undefined, signal)

function credentialStatus(row: Credential, now: number) {
  if (row.revoked_at) {
    return 'revoked'
  }
  if (row.expires_at && Date.parse(row.expires_at) <= now) {
    return 'expired'
  }

  return 'active'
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
  const options = useAccessLogOptions(result.data ?? [])
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ id: string; message: string }>()
  async function revokeCredential(row: Credential) {
    if (busy || !(await confirmAdmin('revokeCredential', copy.revokeDetail, row.name))) {
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      await accessRequest('credentials/' + row.id + '/revoke', 'POST')
      result.refresh()
    } catch (error_) {
      setError({ id: row.id, message: error_ instanceof Error ? error_.message : copy.failed })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack spacing={2}>
      <ResourceListHeader resource="api-access" label={copy.title}>
        {tab === 0 ? (
          <Button
            onClick={() => {
              setCreate(true)
            }}
          >
            {copy.create}
          </Button>
        ) : (
          <AccessLogOptions options={options} />
        )}
      </ResourceListHeader>
      <Tabs
        aria-label={copy.title}
        value={tab}
        onChange={(_, value: number) => {
          options.reset()
          setTab(value)
        }}
      >
        <Tab label={copy.credentials} />
        <Tab label={copy.log} />
      </Tabs>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {tab === 0 ? (
        <>
          {result.data?.length === 0 && <Typography>{copy.noCredentials}</Typography>}
          <EditorSections>
            <EditorSectionList className={styles.credentials}>
              {result.data?.map((row) => {
                const status = credentialStatus(row, now)
                return (
                  <EditorSection
                    key={row.id}
                    title={row.name}
                    status={
                      <Chip
                        component="span"
                        variant="outlined"
                        color={statusColors[status]}
                        label={copy[status]}
                      />
                    }
                  >
                    <Stack spacing={2}>
                      <EditorReadOnlyFields
                        align="start"
                        rows={[
                          {
                            label: copy.grantedPermissions,
                            value: (
                              <Stack component="ul" spacing={0.5} className={styles.grants}>
                                {grantKeys
                                  .filter((grant) => row.permissions.includes(grant))
                                  .map((grant) => (
                                    <PermissionLabel key={grant} grant={grant} />
                                  ))}
                              </Stack>
                            ),
                          },
                          { label: copy.created, value: stamp(row.created_at) },
                          {
                            label: copy.lastUsed,
                            value: row.last_used_at ? stamp(row.last_used_at) : copy.never,
                          },
                          {
                            label: copy.expires,
                            value: row.expires_at ? stamp(row.expires_at) : copy.noExpiry,
                          },
                        ]}
                      />
                      <EntityActions errors={error?.id === row.id ? [error.message] : []}>
                        <EntityAction
                          onClick={() => {
                            options.change({ credential: row.id })
                            setTab(1)
                          }}
                        >
                          {copy.viewActivity}
                        </EntityAction>
                        {!row.revoked_at && (
                          <EntityAction
                            disabled={busy}
                            color="error"
                            onClick={() => void revokeCredential(row)}
                          >
                            {copy.revoke}
                          </EntityAction>
                        )}
                      </EntityActions>
                    </Stack>
                  </EditorSection>
                )
              })}
            </EditorSectionList>
          </EditorSections>
          <Typography variant="body2" color="text.secondary">
            {copy.environment}
          </Typography>
          <PermissionReference />
        </>
      ) : (
        <AccessLog options={options} />
      )}
      {create && (
        <CredentialForm
          onClose={() => {
            setCreate(false)
          }}
          onCreated={result.refresh}
        />
      )}
    </Stack>
  )
}
