import { Box, Button, Chip, Stack, Typography } from '@mui/material'
import { Footprints, RadioTower } from 'lucide-react'

import { ConnectionTestPanel } from '../ui/ConnectionTestPanel'
import { EntityHeader } from '../ui/EntityHeader'
import { Panel } from '../ui/EditorPanels'
import { EditorActionRow } from '../ui/EditorActions'
import { fieldDate, fill, garminHref } from './fieldPresentation'
import type { FieldWorkspaceRead } from '@/admin/field'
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
  testError: string
  onTest: () => void
  onDiscovery: () => void
  onStart: (hike: Planned) => void
}) {
  const validUntil = snapshot.test.valid_until
  const remaining = validUntil ? Math.max(0, Math.ceil((Date.parse(validUntil) - now) / 60_000)) : 0
  const armed = snapshot.discovery.armed_at
  const ready = remaining > 0
  const disabled = Boolean(pending)
  const status = ready
    ? fill(labels.testRemaining, { minutes: remaining })
    : validUntil
      ? labels.testExpired
      : labels.testRequired

  return (
    <>
      <EntityHeader entity="hike" name={labels.title} compact />
      <ConnectionTestPanel
        title={labels.fieldTest}
        verification={snapshot.test.result ?? null}
        error={testError}
        testing={pending === 'test'}
        disabled={disabled}
        onTest={onTest}
        status={
          <Typography variant="body2" color={ready ? 'success.light' : 'text.secondary'}>
            {status}
          </Typography>
        }
        secondaryAction={
          <Button variant="outlined" href={garminHref}>
            {labels.settings}
          </Button>
        }
      />
      <Panel title={labels.discovery} entity="garmin" icon={RadioTower}>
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
            disabled={disabled || (!armed && (!ready || !snapshot.discovery.can_arm))}
            onClick={onDiscovery}
          >
            {armed ? labels.disarm : labels.arm}
          </Button>
        </Stack>
      </Panel>
      <Panel title={labels.planned} entity="hike" icon={Footprints}>
        {armed && (
          <Typography variant="body2" color="text.secondary">
            {labels.disarmToStart}
          </Typography>
        )}
        {snapshot.planned?.length ? (
          <Stack component="ul" spacing={1} sx={{ p: 0, m: 0, listStyle: 'none' }}>
            {snapshot.planned.map((hike) => (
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
                  disabled={disabled || !ready || Boolean(armed)}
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
