import { Box, Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { IconBuildingBroadcastTower } from '@tabler/icons-react'

import { useState } from 'react'
import { ConnectionTestPanel } from '../ui/ConnectionTestPanel'
import { EditorSection } from '../ui/EditorSection'
import { EditorSections } from '../ui/EditorSections'
import { Panel } from '../ui/EditorPanels'
import { EditorActionRow } from '../ui/EditorActions'
import { fieldDate, fill, garminHref } from './fieldPresentation'
import { entityIcons } from '@/admin/entities'
import type { FieldWorkspaceRead } from '@/admin/field'
import { readinessChipSx } from '@/admin/palette'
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
  snapshot: FieldWorkspaceRead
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
  const target =
    picked === undefined
      ? (duplicates.at(0)?.id ?? '')
      : duplicates.some((hike) => hike.id === picked)
        ? picked
        : ''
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
  const status =
    validUntil && !remaining && !error
      ? labels.testExpired
      : simulated
        ? messages.developer.testRequired
        : labels.testRequired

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
              <Chip
                size="small"
                variant="outlined"
                sx={readinessChipSx('ready')}
                label={validity}
              />
            )
          }
        >
          <Stack gap={1} alignItems="stretch">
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
        <Stack alignItems="flex-start" spacing={1}>
          <Chip
            label={armed ? messages.garmin.armed : labels.disarmed}
            color={armed ? 'warning' : 'default'}
            variant="outlined"
          />
          {armed && (
            <Typography variant="body2" color="text.secondary">
              {messages.garmin.discovering}
            </Typography>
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
          <Stack component="ul" spacing={1} sx={{ p: 0, m: 0, listStyle: 'none' }}>
            {planned.map((hike) => (
              <Stack
                key={hike.id}
                component="li"
                direction="row"
                flexWrap="wrap"
                alignItems="center"
                justifyContent="space-between"
                gap={1}
                sx={{ p: 1.25, bgcolor: 'background.paper', borderRadius: 1, minHeight: 64 }}
              >
                <Box sx={{ flex: '1 1 11rem', minWidth: 0, overflowWrap: 'anywhere' }}>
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
