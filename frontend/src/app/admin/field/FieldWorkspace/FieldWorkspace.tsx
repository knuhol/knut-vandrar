'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, Chip, IconButton, Menu, MenuItem, Typography } from '@mui/material'
import { IconDots } from '@tabler/icons-react'

import { AdminMessage } from '../../ui/AdminMessage/AdminMessage'
import { EditorActionRow } from '../../ui/EditorActions/EditorActions'
import { EntityHeader } from '../../ui/EntityHeader/EntityHeader'
import { LifecycleStatus } from '../../ui/LifecycleStatus/LifecycleStatus'
import { OperationStatus } from '../../ui/PersistenceControls/PersistenceControls'
import { useInitialAdminRead } from '../../ui/AdminPage/AdminPage'
import { ReadError } from '../../ui/ReadError'
import { FieldHikeOverview, LiveTracking } from '../FieldReadings/FieldReadings'
import { FieldStart } from '../FieldStart/FieldStart'
import { OvernightOverview } from '../OvernightOverview/OvernightOverview'
import { OvernightReview } from '../OvernightReview/OvernightReview'
import { fieldHikingStatistics, fill } from '../fieldPresentation'
import { FieldReplayControls } from '../FieldReplayControls/FieldReplayControls'
import { useFieldWorkspace } from '../useFieldWorkspace'
import styles from './FieldWorkspace.module.scss'
import { api } from '@/admin/client'
import { entityActionErrors } from '@/admin/entityActions'
import { confirmAdmin, confirmAdminWithText } from '@/admin/confirm'
import {
  FIELD_PATH,
  type FieldNight,
  type FieldWorkspaceRead,
  type OngoingFieldHike,
} from '@/admin/field'
import { MAPSHARE_PATH } from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { replayPath, type ReplayAction } from '@/hiking/replay'
import { record, text } from '@/admin/resources'

const labels = messages.field
const ACTION_MENU = 'field-hike-actions'

type Finish = 'completed' | 'aborted'
type HeldReview = { hike: OngoingFieldHike; night: FieldNight }

export function FieldWorkspace({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { snapshot, readError, pending, run, refresh } = useFieldWorkspace()
  const [now, setNow] = useState(Date.now)
  const [commandErrors, setCommandErrors] = useState<string[]>([])
  const [finishWarning, setFinishWarning] = useState('')
  const [testError, setTestError] = useState<{ target?: string; message: string }>()
  const [savedReview, setSavedReview] = useState(false)
  const [held, setHeld] = useState<HeldReview | null>(null)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const selectedAction = useRef<Finish | null>(null)
  const dirty = Boolean(held || pending)

  useEffect(() => {
    const update = () => {
      setNow(Date.now())
    }
    const timer = window.setInterval(update, 1000)
    document.addEventListener('visibilitychange', update)

    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  useEffect(() => {
    onDirtyChange(dirty)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange])

  async function action(write: () => Promise<unknown>) {
    setCommandErrors([])
    try {
      return await run('action', write)
    } catch (error) {
      setCommandErrors(entityActionErrors(error, messages.garmin.saveFailed))
      return false
    }
  }

  async function test(current: FieldWorkspaceRead, target?: string) {
    setTestError(undefined)
    try {
      await run('test', () =>
        target
          ? api(`${FIELD_PATH}/${target}/replay-test`, 'POST')
          : api(MAPSHARE_PATH + '/connection-test', 'POST', {
              configuration_revision: current.connection_revision,
            }),
      )
    } catch (error) {
      setTestError({
        target,
        message: error instanceof Error ? error.message : messages.garmin.testFailed,
      })
    }
  }

  async function discovery(current: FieldWorkspaceRead) {
    const armedAt = current.discovery.armed_at
    if (
      await confirmAdmin(
        armedAt ? 'disarmDiscovery' : 'armDiscovery',
        armedAt ? messages.garmin.disarmConfirmation : messages.garmin.armConfirmation,
      )
    ) {
      await action(() =>
        api(FIELD_PATH + '/discovery', 'PUT', {
          armed: !armedAt,
          expected_armed_at: armedAt,
          configuration_revision: current.configuration_revision,
        }),
      )
    }
  }

  async function start(id: string, name: string, simulated: boolean) {
    if (
      await confirmAdmin(
        'startHike',
        fill(simulated ? messages.developer.replayStart : labels.startDetail, { name }),
      )
    ) {
      await action(() => api(`${FIELD_PATH}/${id}/start`, 'POST'))
    }
  }

  async function finish(hike: OngoingFieldHike, status: Finish) {
    const complete = status === 'completed'
    const name = hike.name?.trim() || labels.untitled
    const detail = fill(complete ? labels.completeDetail : labels.cancelDetail, { name })
    if (
      !(await confirmAdminWithText(
        complete ? 'complete' : 'cancelFieldHike',
        held ? detail + ' ' + messages.discardUnsavedChanges : detail,
        { expected: name, label: labels.confirmHikeName, backLabel: labels.goBack },
      ))
    ) {
      return
    }
    setFinishWarning('')
    if (
      await action(async () => {
        const saved = record(await api(`${FIELD_PATH}/${hike.id}/finish`, 'POST', { status }))
        const failure = text(saved.final_mapshare_error)
        if (failure) {
          setFinishWarning(fill(labels.finalMapshareFailed, { reason: failure }))
        }
      })
    ) {
      setHeld(null)
      setSavedReview(false)
    }
  }

  async function reportNight(hikeId: string) {
    if (await confirmAdmin('reportNight', labels.reportNightDetail)) {
      await action(() => api(`${FIELD_PATH}/${hikeId}/nights/detect`, 'POST'))
    }
  }

  useInitialAdminRead({ pending: !snapshot && !readError, error: readError, retry: refresh })
  if (!snapshot) {
    return readError ? (
      <ReadError message={readError} retry={refresh} />
    ) : (
      <Typography role="status">{labels.loading}</Typography>
    )
  }

  const live = snapshot.ongoing
  const hike = held && live?.id !== held.hike.id ? held.hike : live
  const refreshedNight =
    held && live?.id === held.hike.id
      ? live.attention.find((night) => night.id === held.night.id)
      : undefined
  const operationalNow = hike?.replay ? Date.parse(hike.replay.time) : now
  const statistics = fieldHikingStatistics(hike?.hiking_progress, operationalNow)
  const savedBadge = savedReview && (
    <Chip role="status" label={labels.saved} color="success" variant="outlined" size="small" />
  )
  const queue = live?.attention ?? []
  const attention = held ? (refreshedNight ?? held.night) : queue.at(0)
  const reportAction = live && !attention && !live.has_active_night && (
    <EditorActionRow inline>
      <Button
        variant="outlined"
        disabled={Boolean(pending) || live.id !== hike?.id}
        onClick={() => {
          void reportNight(live.id)
        }}
      >
        {labels.reportNight}
      </Button>
    </EditorActionRow>
  )

  return (
    <>
      {readError && <ReadError message={readError} retry={refresh} />}
      {!hike && commandErrors.length > 0 && (
        <AdminMessage severity="error" message={commandErrors.join(' ')} />
      )}
      {finishWarning && <AdminMessage severity="warning" message={finishWarning} />}
      {!hike && pending === 'action' && <OperationStatus label={labels.writing} />}
      {hike ? (
        <>
          <EntityHeader
            entity="hike"
            name={hike.name || labels.untitled}
            dirty={Boolean(held)}
            compact
            actionErrors={commandErrors}
            actionProgress={pending === 'action' ? labels.writing : undefined}
            metadata={<LifecycleStatus status="ongoing" />}
            actions={
              <>
                <IconButton
                  aria-label={labels.actions}
                  aria-haspopup="menu"
                  aria-expanded={Boolean(anchor)}
                  aria-controls={anchor ? ACTION_MENU : undefined}
                  onClick={(event) => {
                    setAnchor(event.currentTarget)
                  }}
                  disabled={Boolean(pending) || live?.id !== hike.id}
                >
                  <IconDots aria-hidden />
                </IconButton>
                <Menu
                  id={ACTION_MENU}
                  anchorEl={anchor}
                  open={Boolean(anchor)}
                  onClose={() => {
                    setAnchor(null)
                  }}
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                  transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                  slotProps={{
                    transition: {
                      onExited: () => {
                        const status = selectedAction.current
                        selectedAction.current = null
                        if (status) {
                          void finish(hike, status)
                        }
                      },
                    },
                  }}
                >
                  <MenuItem
                    onClick={() => {
                      selectedAction.current = 'completed'
                      setAnchor(null)
                    }}
                    className={styles.menuAction}
                  >
                    {messages.confirmActions.complete.button}
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      selectedAction.current = 'aborted'
                      setAnchor(null)
                    }}
                    className={styles.menuAction}
                    data-destructive
                  >
                    {messages.confirmActions.cancelFieldHike.button}
                  </MenuItem>
                  <MenuItem
                    component="a"
                    href={adminHref('hikes', hike.id)}
                    className={styles.menuAction}
                  >
                    {labels.standardEditor}
                  </MenuItem>
                </Menu>
              </>
            }
          />
          <FieldHikeOverview
            stages={hike.stages}
            progress={hike.hiking_progress}
            statistics={statistics}
          />
          {attention ? (
            <OvernightReview
              headingBadge={savedBadge}
              key={attention.id}
              hikeId={hike.id}
              night={attention}
              timeZone={hike.time_zone}
              now={operationalNow}
              remaining={queue.filter((night) => night.id !== attention.id).length}
              unavailable={Boolean(held && !refreshedNight && pending !== 'review')}
              pending={Boolean(pending)}
              onHold={(hold) => {
                setHeld(hold ? { hike, night: attention } : null)
                if (hold) {
                  setSavedReview(false)
                }
              }}
              onSave={async (body) => {
                const saved = await run('review', () =>
                  api(`${FIELD_PATH}/${hike.id}/nights/${attention.id}`, 'PUT', body),
                )
                setSavedReview(saved)

                return saved
              }}
              onReject={(revision) =>
                run('review', () =>
                  api(
                    `${FIELD_PATH}/${hike.id}/nights/${attention.id}?revision=${encodeURIComponent(revision)}`,
                    'DELETE',
                  ),
                )
              }
            />
          ) : (
            <OvernightOverview
              headingBadge={savedBadge}
              reportAction={reportAction}
              hike={hike}
              now={operationalNow}
            />
          )}
          <LiveTracking
            tracking={hike.tracking}
            polling={live?.id === hike.id ? snapshot.polling : null}
            now={operationalNow}
            walkingSpeed={statistics.walkingSpeed}
            replay={hike.replay}
          />
          {live?.replay && (
            <FieldReplayControls
              state={live.replay}
              zone={live.time_zone}
              pending={Boolean(pending)}
              onAction={(command: ReplayAction) => {
                void action(() => api(replayPath(live.id), 'POST', { action: command }))
              }}
            />
          )}
        </>
      ) : (
        <FieldStart
          snapshot={snapshot}
          now={now}
          pending={pending}
          testError={testError}
          onTest={(target) => void test(snapshot, target)}
          onDiscovery={() => void discovery(snapshot)}
          onStart={(hike) =>
            void start(hike.id, hike.name || labels.untitled, Boolean(hike.replay_test))
          }
        />
      )}
    </>
  )
}
