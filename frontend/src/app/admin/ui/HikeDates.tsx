import { Box, Stack, Typography } from '@mui/material'
import { DateTimeField } from './DateTimeField'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import { record, text, type Schema, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

export function HikeDates({
  schema,
  issues,
  value,
  root,
  onChange,
}: {
  issues?: Record<string, string>
  schema: Schema
  value: Json
  root: FieldContext
  onChange: (value: Json) => void
}) {
  const current = record(value)
  const zone = text(current.time_zone) || 'UTC'
  let formatter: Intl.DateTimeFormat | undefined
  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    })
  } catch {
    /* The time zone field may contain a partial edit. */
  }
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'datePairs', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gap: 1.25,
          '@container datePairs (min-width: 21rem)': {
            gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
          },
        }}
      >
        {(['planned', 'actual'] as const).map((period) => (
          <Stack key={period} spacing={1}>
            <Typography variant="body2" color="text.secondary">
              {messages.editor[period]}
            </Typography>
            {(['start', 'end'] as const).map((bound) => {
              const key = `${period}_${bound}_at` as const

              if (fieldApplies(schema, key, value, root)) {
                return (
                  <Box key={key} data-field={key}>
                    <DateTimeField
                      compact
                      message={issues?.[key]}
                      onMalformed={(raw) => {
                        onChange({ ...current, [key]: raw })
                      }}
                      label={messages.editor.fieldNames[key]}
                      value={text(current[key]) || null}
                      required={false}
                      disabled={!formatter}
                      hikeZone={formatter ? zone : undefined}
                      onChange={(next) => {
                        onChange({ ...current, [key]: next })
                      }}
                    />
                    {!issues?.[key] && root.readinessFields?.includes(key) && (
                      <Typography color="warning.main" variant="body2">
                        {messages.persistence.missing}
                      </Typography>
                    )}
                  </Box>
                )
              }
              const timestamp = text(current[key])
              return (
                <Typography key={key} variant="listingMetadata" color="text.secondary">
                  {messages.editor[bound]} ·{' '}
                  {timestamp && Number.isFinite(Date.parse(timestamp))
                    ? (formatter?.format(new Date(timestamp)) ?? timestamp)
                    : period === 'planned'
                      ? messages.editor.noneRecorded
                      : messages.editor.readiness[
                          current.status === 'planned' || current.status === 'ongoing'
                            ? 'unavailable'
                            : 'inapplicable'
                        ]}
                </Typography>
              )
            })}
          </Stack>
        ))}
      </Box>
      {typeof root.durationDays === 'number' && (
        <Typography sx={{ mt: 1 }}>
          {messages.editor.savedDuration} · {root.durationDays}
        </Typography>
      )}
    </Box>
  )
}
