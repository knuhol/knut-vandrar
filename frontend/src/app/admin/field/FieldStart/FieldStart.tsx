import { Box, Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { IconBuildingBroadcastTower } from '@tabler/icons-react'

import { useState } from 'react'
import { ConnectionTestPanel } from '../../ui/ConnectionTestPanel/ConnectionTestPanel'
import { EditorSection } from '../../ui/EditorSection/EditorSection'
import { EditorSections } from '../../ui/EditorSections/EditorSections'
import { Panel } from '../../ui/EditorPanels/EditorPanels'
import { EditorActionRow } from '../../ui/EditorActions/EditorActions'
import { FieldPolling } from '../FieldReadings/FieldReadings'
import type { FieldSnapshot } from '../useFieldWorkspace'
import { fieldDate, fill, garminHref } from '../fieldPresentation'
import styles from './FieldStart.module.scss'
import { entityIcons } from '@/admin/entities'
import type { FieldWorkspaceRead } from '@/admin/field'
import { pollNotice } from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'

const labels = messages.field

type Planned = NonNullable<FieldWorkspaceRead['planned']>[number]

export function FieldStart({
  snapshot,
  now,
  pending,
  testError,
  onTest,
  onDiscovery,
  onStart,
}: {
  snapshot: FieldSnapshot
  now: number
  pending?: string
  testError?: { target?: string; message: string }
  onTest: (target?: string) => void
  onDiscovery: () => void
  onStart: (hike: Planned) => void
}) {
  const planned = snapshot.planned ?? []
  const duplicates = planned.filter((hike) => hike.replay_test)
  const [picked, setPicked] = useState<string>()

  let target
  if (picked === undefined) {
    target = duplicates.at(0)?.id ?? ''
  } else if (duplicates.some((hike) => hike.id === picked)) {
    target = picked
  } else {
    target = ''
  }

  const test = duplicates.find((hike) => hike.id === target)?.replay_test ?? snapshot.test
  const simulated = Boolean(target)
  const failureFor = (hikeId?: string) =>
    testError?.target === hikeId ? testError?.message : undefined
  const error = failureFor(target || undefined)
  const validUntil = test.valid_until
  const checkedAt = test.result ? Date.parse(test.result.tested_at) : now
  const remaining =
    validUntil && !error
      ? Math.max(0, Math.ceil((Date.parse(validUntil) - Math.max(now, checkedAt)) / 60_000))
      : 0
  const armed = snapshot.discovery.armed_at
  const disabled = Boolean(pending)
  const ready = (valid?: string | null, hikeId?: string) =>
    !failureFor(hikeId) && Boolean(valid && Date.parse(valid) > now)
  const evidence = [target, test.result?.tested_at, Boolean(remaining), Boolean(error)].join(':')
  const [manual, setManual] = useState<{ evidence: string; open: boolean }>()
  const open = manual?.evidence === evidence ? manual.open : !remaining
  const validity = remaining ? fill(labels.testRemaining, { minutes: remaining }) : undefined

  let status
  if (validUntil && !remaining && !error) {
    status = labels.testExpired
  } else if (simulated) {
    status = messages.developer.testRequired
  } else {
    status = labels.testRequired
  }

  return (
    <>
      <EditorSections>
        <EditorSection
          title={simulated ? messages.developer.simulatedTest : labels.fieldTest}
          expansion={{
            open,
            change: (next) => {
              setManual({ evidence, open: next })
            },
          }}
          status={
            validity && (
              <Chip size="small" variant="outlined" className={styles.ready} label={validity} />
            )
          }
        >
          <Stack className={styles.verification}>
            {duplicates.length > 0 && (
              <TextField
                select
                label={messages.developer.testTarget}
                value={target}
                onChange={(event) => {
                  setPicked(event.target.value)
                }}
                disabled={disabled}
              >
                <MenuItem value="">{messages.garmin.title}</MenuItem>
                {duplicates.map((hike) => (
                  <MenuItem key={hike.id} value={hike.id}>
                    {hike.name || labels.untitled}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <ConnectionTestPanel
              framed={false}
              simulated={simulated}
              verification={test.result ?? null}
              error={error}
              testing={pending === 'test'}
              disabled={disabled}
              onTest={() => {
                onTest(target || undefined)
              }}
              status={
                !validity && (
                  <Typography variant="body2" color="text.secondary">
                    {status}
                  </Typography>
                )
              }
              secondaryAction={
                <Button variant="outlined" href={garminHref}>
                  {labels.settings}
                </Button>
              }
            />
          </Stack>
        </EditorSection>
      </EditorSections>
      <Panel title={labels.discovery} entity="garmin" icon={IconBuildingBroadcastTower}>
        <Stack className={styles.discovery} spacing={1}>
          <Chip
            label={armed ? messages.garmin.armed : labels.disarmed}
            color={armed ? 'warning' : 'default'}
            variant="outlined"
          />
          {armed && (
            <>
              <Typography variant="body2" color="text.secondary">
                {(snapshot.polling && pollNotice(snapshot.polling.health)) ??
                  messages.garmin.discovering}
              </Typography>
              {snapshot.polling && <FieldPolling polling={snapshot.polling} now={now} />}
            </>
          )}
          <Button
            variant="outlined"
            disabled={
              disabled ||
              (!armed && (!ready(snapshot.test.valid_until) || !snapshot.discovery.can_arm))
            }
            onClick={onDiscovery}
          >
            {armed ? labels.disarm : labels.arm}
          </Button>
        </Stack>
      </Panel>
      <Panel title={labels.planned} entity="hike" icon={entityIcons.hike}>
        {armed && (
          <Typography variant="body2" color="text.secondary">
            {labels.disarmToStart}
          </Typography>
        )}
        {!armed &&
          snapshot.can_start_live !== true &&
          planned.some((hike) => !hike.replay_test) && (
            <Typography variant="body2" color="text.secondary">
              {labels.configureTrackingToStart}
            </Typography>
          )}
        {planned.length > 0 ? (
          <Stack component="ul" spacing={1} className={styles.hikes}>
            {planned.map((hike) => (
              <Stack
                key={hike.id}
                component="li"
                direction="row"

                className={styles.hike}
              >
                <Box className={styles.identity}>
                  <Typography variant="listingName">{hike.name || labels.untitled}</Typography>
                  <Typography variant="listingMetadata" color="text.secondary" component="div">
                    {hike.planned_start_at
                      ? fieldDate(hike.time_zone).format(Date.parse(hike.planned_start_at))
                      : labels.noDate}
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  disabled={
                    disabled ||
                    (hike.replay_test
                      ? !ready(hike.replay_test.valid_until, hike.id)
                      : snapshot.can_start_live !== true) ||
                    Boolean(armed)
                  }
                  onClick={() => {
                    onStart(hike)
                  }}
                >
                  {messages.confirmActions.startHike.button}
                </Button>
              </Stack>
            ))}
          </Stack>
        ) : (
          <>
            <Typography>{labels.empty}</Typography>
            <EditorActionRow inline>
              <Button href="/admin" variant="outlined">
                {labels.standardAdmin}
              </Button>
            </EditorActionRow>
          </>
        )}
      </Panel>
    </>
  )
}
