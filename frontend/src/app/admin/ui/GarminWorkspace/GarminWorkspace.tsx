'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Box, Chip, Link, Stack, Typography, buttonClasses } from '@mui/material'
import { IconActivity, IconAlertCircle, IconCirclePause, IconClockHour3 } from '@tabler/icons-react'

import { ConnectionTestPanel, connected } from '../ConnectionTestPanel/ConnectionTestPanel'
import { AdminMessage } from '../AdminMessage/AdminMessage'
import { EditorReadOnlyFields } from '../EditorFieldRow/EditorFieldRow'
import { EditorSection } from '../EditorSection/EditorSection'
import { EditorSections } from '../EditorSections/EditorSections'
import { EntityHeader } from '../EntityHeader/EntityHeader'
import { Panel } from '../EditorPanels/EditorPanels'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { EditorWorkspace } from '../EditorWorkspace/EditorWorkspace'
import { RelationLink } from '../EntityList/RelationshipLink'
import { MapShareSettings, type MapShareSaveScope } from '../MapShareSettings/MapShareSettings'
import { OperationStatus } from '../PersistenceControls/PersistenceControls'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'
import { useAdminPolling } from '../useAdminPolling'
import { useEditableRecord } from '../useEditableRecord'
import styles from './GarminWorkspace.module.scss'
import { api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import type { SectionInfo } from '@/admin/editorStructure'
import {
  MAPSHARE_PATH,
  pollingDetails,
  pollingInterval,
  pollingTime,
  pollNotice,
  relativeAge,
  type DiscoveryState,
  type MapShareSettingsRead,
  type MapShareConnection,
  type MapShareOperations,
} from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'
import { record, valuesEqual } from '@/admin/resources'
import { trackingPointFreshness } from '@/maps/trackingFreshness'

const labels = messages.garmin
const dateTime = adminDateTimeFormatter({ seconds: true })

const sectionIds = ['garmin-status', 'garmin-connection', 'garmin-settings'] as const

type Operation = 'test' | 'arm' | 'disarm' | MapShareSaveScope

type Snapshot = MapShareOperations & { readAt: number }

const presentation = {
  ongoing: { label: labels.active, detail: labels.activeDetail, icon: IconActivity },
  armed: { label: labels.armed, detail: labels.discovering, icon: IconClockHour3 },
  idle: { label: labels.idle, detail: labels.idleDetail, icon: IconCirclePause },
  replay: {
    label: messages.developer.operational,
    detail: labels.replayDetail,
    icon: IconCirclePause,
  },
}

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
  const age = relativeAge((now - Date.parse(at)) / 1000)

  return (
    <Box component="time" dateTime={at} title={formatted}>
      {age}
    </Box>
  )
}

function TrackingReadings({ current }: { current: Snapshot }) {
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

  const hikeRows = current.ongoing_hike
    ? [
        {
          label: messages.directories.linked.hike.one,
          value: <RelationLink link={{ ...current.ongoing_hike, entity: 'hike' }} />,
        },
      ]
    : []
  const {
    polling,
    last_tracking_point: lastPoint,
    last_successful_poll: lastSuccess,
    last_poll_attempt: lastAttempt,
  } = current
  if (polling.mode === 'replay') {
    return <EditorReadOnlyFields rows={hikeRows} />
  }

  const readingsNow = active ? pollingTime(polling.as_of, current.readAt, now) : undefined
  const freshness = trackingPointFreshness(
    readingsNow !== undefined && lastPoint ? ageMinutes(lastPoint, readingsNow) : undefined,
    current.tracking_interval_minutes,
  )

  return (
    <EditorReadOnlyFields
      rows={[
        ...hikeRows,
        ...(armed
          ? [{ label: labels.armedSince, value: <Timestamp at={armed} now={readingsNow} /> }]
          : []),
        {
          label: labels.lastSuccess,
          value: <Timestamp at={lastSuccess} now={readingsNow} />,
        },
        {
          label: labels.lastPoint,
          value: (
            <Box component="span" className={styles.point} data-freshness={freshness}>
              <Timestamp at={lastPoint} now={readingsNow} />
              {freshness !== 'recent' && (
                <> · {freshness === 'overdue' ? labels.pointLate : labels.pointStale}</>
              )}
            </Box>
          ),
        },
        ...(active
          ? [
              {
                label: labels.lastAttempt,
                value: <Timestamp at={lastAttempt} now={readingsNow} />,
              },
            ]
          : []),
        ...(active ? pollingDetails(current.polling) : []),
      ]}
    />
  )
}

export function GarminWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [current, setCurrent] = useState<Snapshot>()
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
  const savedConfig = useRef<{ revision: string; interval?: number }>(undefined)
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
        const readSignal = AbortSignal.any([signal, deadline])
        const next = (await api(
          MAPSHARE_PATH + '/operations',
          'GET',
          undefined,
          readSignal,
        )) as MapShareOperations
        const readAt = Date.now()
        if (
          savedConfig.current?.revision !== next.configuration_revision ||
          savedConfig.current.interval !== next.tracking_interval_minutes
        ) {
          const { configuration_revision: revision, ...config } = (await api(
            MAPSHARE_PATH,
            'GET',
            undefined,
            readSignal,
          )) as MapShareSettingsRead
          if (signal.aborted || request.current !== sequence) {
            return
          }
          accept(config)
          savedConfig.current = {
            revision,
            interval: config.tracking_interval_minutes,
          }
        }
        if (!signal.aborted && request.current === sequence) {
          setCurrent({
            ...next,
            readAt,
            verification:
              savedConfig.current.revision === next.configuration_revision
                ? next.verification
                : null,
          })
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

  const refresh = useCallback(
    async (signal: AbortSignal) => {
      if (!command.current) {
        await read(signal)
      }
    },
    [read],
  )
  const { signal: refreshSignal } = useAdminPolling(refresh, retry)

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

  const retryRead = () => {
    setReadError(false)
    setRetry((previous) => previous + 1)
  }
  useInitialAdminRead({
    pending: !current && !readError,
    error: readError && labels.unavailable,
    retry: retryRead,
  })
  if (!current) {
    return readError ? (
      <ReadError message={labels.unavailable} retry={retryRead} />
    ) : (
      <Typography role="status">{labels.waitingForStatus}</Typography>
    )
  }

  const armed = current.discovery.armed_at
  const toggleLabel = armed ? messages.disarmDiscovery : messages.armDiscovery
  const unavailable = !armed && !current.discovery.can_arm

  let discoveryHint
  if (armed) {
    discoveryHint = undefined
  } else if (current.discovery.ongoing) {
    discoveryHint = labels.ongoingPreventsArming
  } else if (dirty) {
    discoveryHint = labels.saveBeforeArming
  } else if (unavailable && current.mapshare_url) {
    discoveryHint = labels.passwordUnavailable
  }

  const health = current.polling_health
  const pollError = health === 'failed' || health === 'stale' || health === 'unavailable'
  const ongoing = current.ongoing_hike
  const savedPassword = record(state.baseline).password
  const verification = current.verification
  const passwordDirty = !valuesEqual(record(state.value).password, savedPassword)

  async function testConnection(revision: string) {
    await run('test', async () => {
      const result = (await api(MAPSHARE_PATH + '/connection-test', 'POST', {
        configuration_revision: revision,
      })) as MapShareConnection
      setCurrent((previous) => previous && { ...previous, verification: result })
    })
  }

  async function toggleDiscovery(snapshot: MapShareOperations) {
    const action = armed ? 'disarmDiscovery' : 'armDiscovery'
    if (await confirmAdmin(action, armed ? labels.disarmConfirmation : labels.armConfirmation)) {
      await run(armed ? 'disarm' : 'arm', async () => {
        const discovery = (await api(MAPSHARE_PATH + '/discovery', 'PUT', {
          armed: !armed,
          expected_armed_at: armed,
          configuration_revision: snapshot.configuration_revision,
        })) as DiscoveryState
        const readAt = Date.now()
        const active = Boolean(discovery.armed_at) || discovery.ongoing
        const health = active ? 'waiting' : 'idle'
        setCurrent((previous) => {
          let pollMode: 'armed' | 'ongoing' | 'idle' = 'idle'
          if (discovery.armed_at) {
            pollMode = 'armed'
          } else if (discovery.ongoing) {
            pollMode = 'ongoing'
          }

          return (
            previous && {
              ...previous,
              discovery,
              readAt,
              polling_expected: active,
              polling_health: health,
              polling: {
                as_of: discovery.armed_at ?? previous.polling.as_of,
                mode: pollMode,
                health,
                interval_seconds: previous.polling_interval_seconds,
                attempt_age_seconds: null,
                success_age_seconds: null,
                covered_until: null,
                next_attempt_at: null,
                outcome: null,
              },
              last_poll_attempt: active ? null : previous.last_poll_attempt,
              last_successful_poll: active ? null : previous.last_successful_poll,
              poll_error: null,
            }
          )
        })
      })
    }
  }

  const mode = presentation[current.polling.mode]
  const TrackingIcon = pollError ? IconAlertCircle : mode.icon

  let connectionProgress: 'ready' | 'missing' | 'incomplete'
  if (connected(verification)) {
    connectionProgress = 'ready'
  } else if (!current.mapshare_url || !savedPassword) {
    connectionProgress = 'missing'
  } else {
    connectionProgress = 'incomplete'
  }

  const structure: SectionInfo[] = [
    { id: sectionIds[0], title: labels.status, progress: pollError ? 'incomplete' : 'action' },
    {
      id: sectionIds[1],
      title: labels.configuration,
      progress: connectionProgress,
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
        <EntityHeader
          entity="garmin"
          name={labels.title}
          metadata={readError && <AdminMessage severity="warning" message={labels.refreshFailed} />}
        />
        <EditorSection
          sectionId={sectionIds[0]}
          title={labels.status}
          status={
            <Chip
              variant="outlined"
              color={pollError ? 'error' : 'default'}
              icon={<TrackingIcon size={15} aria-hidden />}
              label={pollError ? labels.trackingError : mode.label}
            />
          }
        >
          <Stack>
            <Panel title={labels.activity} icon={IconActivity} entity="garmin">
              <Stack spacing={0.5}>
                <Typography
                  variant="body2"
                  sx={{ color: pollError ? 'error.light' : 'text.secondary' }}
                >
                  {pollError ? pollNotice(health, current.poll_error) : mode.detail}
                </Typography>
                {health === 'waiting' && (
                  <Typography variant="body2" color="textSecondary">
                    {pollNotice(health)}
                  </Typography>
                )}
              </Stack>
              <TrackingReadings key={armed ?? ongoing?.id ?? 'idle'} current={current} />
            </Panel>
            <Stack className={styles.discovery}>
              <EditorActionRow>
                <Button
                  variant="contained"
                  disabled={Boolean(operation) || unavailable || (!armed && dirty)}
                  aria-disabled={readError || undefined}
                  className={readError ? buttonClasses.disabled : undefined}
                  onClick={readError ? undefined : () => void toggleDiscovery(current)}
                >
                  {toggleLabel}
                </Button>
              </EditorActionRow>
              {discoveryHint && (
                <Typography variant="body2" color="textSecondary">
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
                {
                  label: labels.pollInterval,
                  value: pollingInterval(current.polling_interval_seconds),
                },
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
