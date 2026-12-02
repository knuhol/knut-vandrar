import { Fragment } from 'react'
import { Box, FormLabel, Stack, Typography } from '@mui/material'
import { Calculator, Clock } from 'lucide-react'
import { HikeAutomationComparisonCell, hikeComparisonInset } from './HikeAutomationIndicator'
import { DateTimeField } from './DateTimeField'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { requiredHikeDates } from '@/admin/hikeWorkflow'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import { record, text, type Schema, type Json } from '@/admin/resources'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function HikeDates({
  schema,
  issues,
  value,
  root,
  onChange,
  showAutomation = false,
}: {
  showAutomation?: boolean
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
    formatter = adminDateTimeFormatter({ timeZone: zone })
  } catch {
    // A partially edited time zone cannot be used to convert a wall time.
  }
  const periods = ['planned', 'actual'] as const
  const savedPeriod = (root.savedStatus ?? current.status) === 'planned' ? 'planned' : 'actual'
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'auto repeat(2,minmax(0,1fr))',
        alignItems: 'start',
        columnGap: 1.25,
        rowGap: 1,
        '& .MuiTextField-root': { width: '100%' },
        '& input': { minWidth: 0 },
        '& .MuiInputLabel-root': { clipPath: 'inset(50%)', width: 1, height: 1 },
        '& legend': { width: 0 },
      }}
    >
      {periods.map((period, index) => (
        <Typography
          key={period}
          variant="body2"
          color="text.secondary"
          sx={{
            gridColumn: index + 2,
            paddingInlineStart: showAutomation ? hikeComparisonInset : undefined,
          }}
        >
          {messages.editor[period]}
        </Typography>
      ))}
      {(['start', 'end'] as const).map((bound) => (
        <Fragment key={bound}>
          <FormLabel
            component="span"
            required={periods.some((period) =>
              requiredHikeDates(current.status).includes(period + '_' + bound + '_at'),
            )}
            sx={{ display: 'flex', alignItems: 'center', minHeight: 40 }}
          >
            {messages.editor[bound]}
          </FormLabel>
          {periods.map((period) => {
            const key = `${period}_${bound}_at` as const
            const timestamp = text(current[key])
            const applies = fieldApplies(schema, key, value, root)
            const future =
              !timestamp &&
              period === 'actual' &&
              (current.status === 'planned' || current.status === 'ongoing')
            const control = applies ? (
              <Box data-field={key} sx={{ minWidth: 0 }}>
                <DateTimeField
                  compact
                  label={messages.editor.fieldNames[key]}
                  value={timestamp || null}
                  message={issues?.[key]}
                  mandatory={requiredHikeDates(current.status).includes(key)}
                  required={false}
                  disabled={!formatter}
                  hikeZone={formatter ? zone : undefined}
                  onMalformed={(raw) => {
                    onChange({ ...current, [key]: raw })
                  }}
                  onChange={(next) => {
                    onChange({ ...current, [key]: next })
                  }}
                />
                {!issues?.[key] && root.readinessFields?.includes(key) && (
                  <Typography color={adminColor('readiness', 'missing')} variant="body2">
                    {messages.persistence.missing}
                  </Typography>
                )}
              </Box>
            ) : (
              <Box
                sx={{
                  px: 1.25,
                  minHeight: 40,
                  display: 'flex',
                  alignItems: 'center',
                  border: 1,
                  borderStyle: future ? 'dashed' : 'solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                }}
              >
                {future && (
                  <Clock size={15} aria-hidden style={{ marginInlineEnd: 6, flexShrink: 0 }} />
                )}
                <Typography variant="body2" color="text.secondary">
                  {timestamp && Number.isFinite(Date.parse(timestamp))
                    ? (formatter?.format(new Date(timestamp)) ?? timestamp)
                    : future
                      ? bound === 'start'
                        ? messages.hikeEditor.awaitingStart
                        : messages.hikeEditor.awaitingFinish
                      : messages.editor.noneRecorded}
                </Typography>
              </Box>
            )
            return showAutomation ? (
              <HikeAutomationComparisonCell
                key={key}
                section="journey"
                field={applies ? key : undefined}
                fieldLabel={messages.editor.fieldNames[key]}
              >
                {control}
              </HikeAutomationComparisonCell>
            ) : (
              <Fragment key={key}>{control}</Fragment>
            )
          })}
        </Fragment>
      ))}
      {root.savedStatus && root.savedStatus !== current.status && (
        <Typography variant="caption" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
          {messages.hikeEditor.lifecycleDates}
        </Typography>
      )}
      {typeof root.durationDays === 'number' && (
        <>
          <Typography color="text.secondary">{messages.hikeEditor.duration}</Typography>
          <Stack
            direction="row"
            gap={0.75}
            alignItems="center"
            sx={{
              gridColumn: savedPeriod === 'planned' ? 2 : 3,
              paddingInlineStart: showAutomation ? hikeComparisonInset : undefined,
            }}
          >
            <Calculator size={15} aria-label={messages.editor.savedDuration} />
            <Typography fontWeight={600}>
              {messages.hikeEditor.days.replace('{count}', String(root.durationDays))}
            </Typography>
          </Stack>
        </>
      )}
    </Box>
  )
}
