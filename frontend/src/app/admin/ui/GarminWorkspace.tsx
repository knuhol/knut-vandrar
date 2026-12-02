'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Box, Chip, Link, Stack, Typography } from '@mui/material'
import { Activity, CircleAlert, CirclePause, Clock3, RadioTower } from 'lucide-react'

import { AdminMessage } from './AdminMessage'
import { EditorReadOnlyFields } from './EditorFieldRow'
import { EditorSection } from './EditorSection'
import { EditorSections } from './EditorSections'
import { EntityHeader } from './EntityHeader'
import { Panel } from './EditorPanels'
import { EditorActionRow } from './EditorActions'
import { EditorWorkspace } from './EditorWorkspace'
import { RelationLink } from './EntityList/Relations'
import { MapShareSettings, type MapShareSaveScope } from './MapShareSettings'
import { OperationStatus } from './PersistenceControls'
import { ReadError } from './ReadError'
import { useEditableRecord } from './useEditableRecord'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import type { SectionInfo } from '@/admin/editorStructure'
import {
  mapsharePath,
  type DiscoveryState,
  type MapShareConnection,
  type MapShareOperations,
} from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'
import { record, valuesEqual } from '@/admin/resources'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.garmin
const dateTime = adminDateTimeFormatter({ seconds: true })
const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

const sectionIds = ['garmin-status', 'garmin-connection', 'garmin-settings'] as const

type Operation = 'test' | 'arm' | 'disarm' | MapShareSaveScope

function ageMinutes(at: string, now: number) {
  return Math.max(0, (now - Date.parse(at)) / 60_000)
}

function Timestamp({ at, now }: { at?: string | null; now?: number }) {
  if (!at) {
    return '—'
  }
  const formatted = dateTime.format(Date.parse(at))
  if (now === undefined) {
    return <time dateTime={at}>{formatted}</time>
  }
  const minutes = Math.floor(ageMinutes(at, now))
  const age =
    minutes >= 1440
      ? relativeTime.format(-Math.floor(minutes / 1440), 'day')
      : minutes >= 60
        ? relativeTime.format(-Math.floor(minutes / 60), 'hour')
        : minutes > 0
          ? relativeTime.format(-minutes, 'minute')
          : relativeTime.format(-Math.max(0, Math.floor((now - Date.parse(at)) / 1000)), 'second')
  return (
    <Box component="time" dateTime={at} title={formatted}>
      {age}
    </Box>
  )
}

function TrackingReadings({ current, error }: { current: MapShareOperations; error: boolean }) {
  const {
    polling_expected: active,
    discovery: { armed_at: armed },
  } = current
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) {
      return
    }
    const clock = window.setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      window.clearInterval(clock)
    }
  }, [active])

  const readingsNow = active ? now : undefined
  const lastPoint = current.last_tracking_point
  const lastSuccess = current.last_successful_poll
  const lastAttempt = current.last_poll_attempt
  const currentPoll = (at?: string | null) => at && (!armed || Date.parse(at) >= Date.parse(armed))
  const freshness = trackingPointFreshness(
    active && lastPoint ? ageMinutes(lastPoint, now) : undefined,
    current.configuration.tracking_interval_minutes,
  )
  const pointColor =
    freshness === 'stale' ? 'error.light' : freshness === 'overdue' ? 'warning.light' : undefined
  return (
    <EditorReadOnlyFields
      rows={[
        ...(current.ongoing_hike
          ? [
              {
                label: messages.directories.linked.hike.one,
                value: <RelationLink link={{ ...current.ongoing_hike, entity: 'hike' }} />,
              },
            ]
          : []),
        ...(armed ? [{ label: labels.armedSince, value: <Timestamp at={armed} now={now} /> }] : []),
        {
          label: labels.lastSuccess,
          value: (
            <Timestamp at={lastSuccess} now={currentPoll(lastSuccess) ? readingsNow : undefined} />
          ),
        },
        {
          label: labels.lastPoint,
          value: (
            <Box component="span" sx={{ color: pointColor }}>
              <Timestamp at={lastPoint} now={readingsNow} />
              {freshness !== 'recent' && (
                <> · {freshness === 'overdue' ? labels.pointLate : labels.pointStale}</>
              )}
            </Box>
          ),
        },
        ...(error
          ? [
              {
                label: labels.lastAttempt,
                value: (
                  <Timestamp
                    at={lastAttempt}
                    now={currentPoll(lastAttempt) ? readingsNow : undefined}
                  />
                ),
              },
            ]
          : []),
      ]}
    />
  )
}

function connected(result: MapShareOperations['verification']) {
  return result?.status === 'connected' || result?.status === 'empty'
}

function ConnectionTestPanel({
  verification,
  error,
  passwordDirty,
  testing,
  disabled,
  onTest,
}: {
  verification: MapShareOperations['verification']
  error?: string
  passwordDirty: boolean
  testing: boolean
  disabled: boolean
  onTest: () => void
}) {
  const verified = connected(verification)
  return (
    <Panel title={labels.connectionTest} icon={RadioTower} entity="garmin">
      {testing ? (
        <OperationStatus label={labels.testing} />
      ) : error ? (
        <AdminMessage severity="error" title={labels.testFailed} message={error} />
      ) : verification ? (
        <AdminMessage
          severity={verified ? 'success' : 'error'}
          title={
            verified ? labels.verification.connected : labels.verification[verification.status]
          }
          message={
            verification.status === 'empty'
              ? labels.verification.empty
              : (verification.detail ?? undefined)
          }
        >
          <Typography component="div" variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {labels.lastTested}{' '}
            <time dateTime={verification.tested_at}>
              {dateTime.format(Date.parse(verification.tested_at))}
            </time>
          </Typography>
        </AdminMessage>
      ) : (
        <AdminMessage message={labels.notTested} />
      )}
      {passwordDirty && (
        <Typography variant="body2" color="text.secondary">
          {labels.saveBeforeTest}
        </Typography>
      )}
      <Button type="button" variant="outlined" disabled={disabled} onClick={onTest}>
        {labels.test}
      </Button>
    </Panel>
  )
}

export function GarminWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [current, setCurrent] = useState<MapShareOperations>()
  const [readError, setReadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [operation, setOperation] = useState<Operation>()
  const [testError, setTestError] = useState<{
    revision: string
    testedAt?: string
    message: string
  }>()
  const [discoveryError, setDiscoveryError] = useState('')
  const command = useRef(false)
  const request = useRef(0)
  const refreshSignal = useRef<AbortSignal>(undefined)
  const state = useEditableRecord(() => null)
  const accept = state.accept
  const dirty = !valuesEqual(state.baseline, state.value)
  useEffect(() => {
    onDirtyChange(dirty || Boolean(operation))
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, operation, onDirtyChange])

  const read = useCallback(
    async (signal: AbortSignal) => {
      const sequence = ++request.current
      const deadline = AbortSignal.timeout(8000)
      try {
        signal.throwIfAborted()
        const next = (await api(
          mapsharePath + '/operations',
          'GET',
          undefined,
          AbortSignal.any([signal, deadline]),
        )) as MapShareOperations
        if (!signal.aborted && request.current === sequence) {
          accept(next.configuration)
          setCurrent(next)
          setReadError(false)
        }
      } catch {
        if (!signal.aborted && request.current === sequence) {
          setReadError(true)
        }
      }
    },
    [accept],
  )

  useEffect(() => {
    const controller = new AbortController()
    refreshSignal.current = controller.signal
    let timer: number
    async function refresh() {
      if (!command.current) {
        await read(controller.signal)
      }
      if (!controller.signal.aborted) {
        timer = window.setTimeout(() => void refresh(), 10_000)
      }
    }
    void refresh()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [read, retry])

  async function run(kind: Operation, action: () => Promise<void>) {
    const signal = refreshSignal.current
    if (command.current || !signal || signal.aborted) {
      return
    }
    command.current = true
    request.current += 1
    setOperation(kind)
    if (kind === 'test') {
      setTestError(undefined)
    } else if (kind === 'arm' || kind === 'disarm') {
      setDiscoveryError('')
    }
    try {
      await action()
    } catch (error) {
      const message = error instanceof Error ? error.message : messages.saveFailed
      if (kind === 'test' && current) {
        setTestError({
          revision: current.configuration_revision,
          testedAt: current.verification?.tested_at,
          message,
        })
      } else if (kind === 'arm' || kind === 'disarm') {
        setDiscoveryError(message)
      }
    } finally {
      await read(signal)
      command.current = false
      setOperation(undefined)
    }
  }

  if (!current) {
    return readError ? (
      <ReadError
        message={labels.unavailable}
        retry={() => {
          setRetry((previous) => previous + 1)
        }}
      />
    ) : (
      <Typography role="status">{labels.waitingForStatus}</Typography>
    )
  }

  const armed = current.discovery.armed_at
  const toggleLabel = armed ? messages.disarmDiscovery : messages.armDiscovery
  const unavailable = !armed && !current.discovery.can_arm
  const discoveryHint = armed
    ? undefined
    : current.discovery.ongoing
      ? labels.ongoingPreventsArming
      : dirty
        ? labels.saveBeforeArming
        : unavailable && current.mapshare_url
          ? labels.passwordUnavailable
          : undefined
  const pollProblem = {
    failed: current.poll_error || labels.pollFailed,
    stale: labels.pollStale,
    unavailable: labels.pollUnavailable,
  }
  const health = current.polling_health
  const pollError = health === 'failed' || health === 'stale' || health === 'unavailable'
  const ongoing = current.ongoing_hike
  const savedPassword = record(state.baseline).password
  const verification =
    savedPassword === current.configuration.password ? current.verification : null
  const passwordDirty = !valuesEqual(record(state.value).password, savedPassword)
  const pollingMinutes = new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(
    current.polling_interval_seconds / 60,
  )

  async function testConnection(revision: string) {
    await run('test', async () => {
      const result = (await api(mapsharePath + '/connection-test', 'POST', {
        configuration_revision: revision,
      })) as MapShareConnection
      setCurrent((previous) => previous && { ...previous, verification: result })
    })
  }

  async function toggleDiscovery(snapshot: MapShareOperations) {
    const action = armed ? 'disarmDiscovery' : 'armDiscovery'
    if (await confirmAdmin(action, armed ? labels.disarmConfirmation : labels.armConfirmation)) {
      await run(armed ? 'disarm' : 'arm', async () => {
        const discovery = (await api(mapsharePath + '/discovery', 'PUT', {
          armed: !armed,
          expected_armed_at: armed,
          configuration_revision: snapshot.configuration_revision,
        })) as DiscoveryState
        setCurrent(
          (previous) =>
            previous && {
              ...previous,
              discovery,
              polling_expected: Boolean(discovery.armed_at) || discovery.ongoing,
              polling_health: discovery.armed_at
                ? 'waiting'
                : discovery.ongoing
                  ? previous.polling_health
                  : 'idle',
              poll_error: discovery.ongoing ? previous.poll_error : null,
            },
        )
      })
    }
  }

  const trackingLabel = pollError
    ? labels.trackingError
    : ongoing
      ? labels.active
      : armed
        ? labels.armed
        : labels.idle
  const TrackingIcon = pollError ? CircleAlert : ongoing ? Activity : armed ? Clock3 : CirclePause

  const structure: SectionInfo[] = [
    { id: sectionIds[0], title: labels.status, progress: pollError ? 'incomplete' : 'action' },
    {
      id: sectionIds[1],
      title: labels.configuration,
      progress: connected(verification)
        ? 'ready'
        : !current.mapshare_url || !savedPassword
          ? 'missing'
          : 'incomplete',
    },
    { id: sectionIds[2], title: labels.trackingSettings, progress: 'ready' },
  ]

  return (
    <EditorWorkspace entity="garmin">
      <EditorSections
        linked
        sequentialNavigation
        initialSection={sectionIds[0]}
        structure={structure}
      >
        <Box sx={{ pb: 2.5 }}>
          <Stack spacing={1}>
            <EntityHeader compact entity="garmin" name={labels.title} />
            {readError && <AdminMessage severity="warning" message={labels.refreshFailed} />}
          </Stack>
        </Box>
        <EditorSection
          sectionId={sectionIds[0]}
          title={labels.status}
          status={
            <Chip
              variant="outlined"
              color={pollError ? 'error' : 'default'}
              icon={<TrackingIcon size={15} aria-hidden />}
              label={trackingLabel}
            />
          }
        >
          <Stack>
            <Panel title={labels.activity} icon={Activity} entity="garmin">
              <Stack spacing={0.5}>
                <Typography variant="body2" color={pollError ? 'error.light' : 'text.secondary'}>
                  {pollError
                    ? pollProblem[health]
                    : ongoing
                      ? labels.activeDetail
                      : armed
                        ? labels.discovering
                        : labels.idleDetail}
                </Typography>
                {health === 'waiting' && (
                  <Typography variant="body2" color="text.secondary">
                    {labels.pollWaiting}
                  </Typography>
                )}
              </Stack>
              <TrackingReadings
                key={armed ?? ongoing?.id ?? 'idle'}
                current={current}
                error={pollError}
              />
            </Panel>
            <Stack gap={0.5}>
              <EditorActionRow>
                <Button
                  variant="contained"
                  disabled={Boolean(operation) || readError || unavailable || (!armed && dirty)}
                  onClick={() => void toggleDiscovery(current)}
                >
                  {toggleLabel}
                </Button>
              </EditorActionRow>
              {discoveryHint && (
                <Typography variant="body2" color="text.secondary">
                  {discoveryHint}
                </Typography>
              )}
              {operation === 'arm' && !armed && <OperationStatus label={labels.arming} />}
              {operation === 'disarm' && armed && <OperationStatus label={labels.disarming} />}
              {discoveryError && <AdminMessage severity="error" message={discoveryError} />}
            </Stack>
          </Stack>
        </EditorSection>
        <EditorSection sectionId={sectionIds[1]} title={labels.configuration}>
          <MapShareSettings
            scope="connection"
            state={state}
            saving={operation === 'connection'}
            blocked={Boolean(operation) && operation !== 'connection'}
            runSave={(action) => run('connection', action)}
            onConnectionSaved={() => {
              setCurrent((previous) => previous && { ...previous, verification: null })
              setTestError(undefined)
            }}
            connectionTest={
              <ConnectionTestPanel
                verification={verification}
                error={
                  testError?.revision === current.configuration_revision &&
                  testError.testedAt === verification?.tested_at
                    ? testError.message
                    : undefined
                }
                passwordDirty={passwordDirty}
                testing={operation === 'test'}
                disabled={Boolean(operation) || readError}
                onTest={() => void testConnection(current.configuration_revision)}
              />
            }
          >
            <EditorReadOnlyFields
              rows={[
                {
                  label: labels.account,
                  value: current.mapshare_url ? (
                    <Link href={current.mapshare_url} target="_blank" rel="noopener">
                      {new URL(current.mapshare_url).pathname.slice(1)}
                    </Link>
                  ) : (
                    labels.accountUnavailable
                  ),
                },
                { label: labels.pollInterval, value: `${pollingMinutes} ${labels.minuteUnit}` },
              ]}
            />
          </MapShareSettings>
        </EditorSection>
        <EditorSection sectionId={sectionIds[2]} title={labels.trackingSettings}>
          <MapShareSettings
            scope="tracking"
            state={state}
            saving={operation === 'tracking'}
            blocked={Boolean(operation) && operation !== 'tracking'}
            runSave={(action) => run('tracking', action)}
          />
        </EditorSection>
      </EditorSections>
    </EditorWorkspace>
  )
}
