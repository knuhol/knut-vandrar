import { useCallback } from 'react'
import { Stack, Typography } from '@mui/material'
import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { api, ApiError } from '@/admin/client'
import { record } from '@/admin/resources'
import { hikeLocalTime } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'

export function TrackingFix({ id, zone }: { id: string; zone: string }) {
  const read = useCallback(
    async (signal: AbortSignal) => {
      try {
        return record(await api(`hikes/${id}/tracking-progress`, 'GET', undefined, signal))
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          return null
        }
        throw error
      }
    },
    [id],
  )
  const { data, error, refresh } = useEditorRead(read)
  if (error) {
    return <ReadError message={error} retry={refresh} />
  }
  if (data === undefined) {
    return null
  }
  const recorded = data?.latest_recorded_at
  const interval = data?.tracking_interval_minutes
  return (
    <Stack gap={0.5}>
      <Typography variant="body2">
        {messages.hikeEditor.latestFix} ·{' '}
        {typeof recorded === 'string'
          ? hikeLocalTime(recorded, zone).slice(0, 16).replace('T', ' ') + ' (' + zone + ')'
          : messages.hikeEditor.noFix}
      </Typography>
      {typeof interval === 'number' && (
        <Typography variant="body2">
          {messages.hikeEditor.reportingInterval} ·{' '}
          {messages.hikeEditor.minutes.replace('{count}', String(interval))}
        </Typography>
      )}
    </Stack>
  )
}
