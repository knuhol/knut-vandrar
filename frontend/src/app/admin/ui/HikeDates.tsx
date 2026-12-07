import { Box, Stack, Typography } from '@mui/material'
import { Calculator, Clock } from 'lucide-react'
import { HikeAutomationIndicator } from './HikeAutomationIndicator'
import { EditorComparison } from './EditorComparison'
import { DateTimeField } from './DateTimeField'
import { usableInputWidth } from './adminFormLayout'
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
  const zone = text(current.time_zone)
  let formatter: Intl.DateTimeFormat | undefined
  try {
    if (zone) {
      formatter = adminDateTimeFormatter({ timeZone: zone })
    }
  } catch {
    // A partially edited time zone cannot be used to convert a wall time.
  }
  const periods = ['planned', 'actual'] as const
  const requiredDates = requiredHikeDates(current.status)
  const savedPeriod = (root.savedStatus ?? current.status) === 'planned' ? 'planned' : 'actual'
  return (
    <>
      {!formatter && (
        <Typography variant="body2" color="text.secondary">
          {messages.hikeImport.resolveTimeZone}
        </Typography>
      )}
      <EditorComparison
        columns={[messages.editor.planned, messages.editor.actual]}
        width="medium"
        minimumInput={usableInputWidth.dateTime}
        summary={
          typeof root.durationDays === 'number' || typeof root.durationMinutes === 'number'
            ? {
                label: messages.hikeEditor.duration,
                column: savedPeriod === 'planned' ? 0 : 1,
                content: (
                  <Stack direction="row" gap={0.75} alignItems="center">
                    <Calculator size={15} aria-label={messages.editor.savedDuration} />
                    <Typography fontWeight={600}>
                      {typeof root.durationDays === 'number'
                        ? messages.hikeEditor.days.replace('{count}', String(root.durationDays))
                        : messages.hikeImport.elapsed
                            .replace(
                              '{hours}',
                              String(Math.floor(Number(root.durationMinutes) / 60)),
                            )
                            .replace('{minutes}', String(Number(root.durationMinutes) % 60))}
                    </Typography>
                  </Stack>
                ),
              }
            : undefined
        }
        rows={(['start', 'end'] as const).map((bound) => ({
          label: messages.editor[bound],
          required: [
            requiredDates.includes(`planned_${bound}_at`),
            requiredDates.includes(`actual_${bound}_at`),
          ],
          indicators: showAutomation
            ? (periods.map((period) => {
                const field = `${period}_${bound}_at` as const
                return period === 'actual' ? (
                  <HikeAutomationIndicator
                    key={field}
                    section="journey"
                    field={field}
                    fieldLabel={messages.editor.fieldNames[field]}
                    readOnlyReason={
                      fieldApplies(schema, field, value, root)
                        ? undefined
                        : messages.hikeImport.dateReadOnly
                    }
                  />
                ) : null
              }) as [React.ReactNode, React.ReactNode])
            : undefined,
          values: periods.map((period) => {
            const key = `${period}_${bound}_at` as const
            const timestamp = text(current[key])
            const applies = formatter && fieldApplies(schema, key, value, root)
            const future =
              !timestamp &&
              period === 'actual' &&
              (current.status === 'planned' || current.status === 'ongoing')
            return applies ? (
              <Box key={key} data-field={key} sx={{ minWidth: 0 }}>
                <DateTimeField
                  compact
                  label={messages.editor.fieldNames[key]}
                  value={timestamp || null}
                  message={issues?.[key]}
                  mandatory={requiredDates.includes(key)}
                  required={false}
                  hikeZone={zone}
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
                key={key}
                data-comparison-read-only
                sx={{
                  px: 1.25,
                  minHeight: 'var(--admin-field-height)',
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
                <Typography color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  <span
                    title={
                      formatter
                        ? messages.hikeImport.dateReadOnly
                        : messages.hikeImport.resolveTimeZone
                    }
                  >
                    {timestamp && Number.isFinite(Date.parse(timestamp))
                      ? (formatter?.format(new Date(timestamp)) ?? timestamp)
                      : future
                        ? bound === 'start'
                          ? messages.hikeEditor.awaitingStart
                          : messages.hikeEditor.awaitingFinish
                        : messages.editor.noneRecorded}
                  </span>
                </Typography>
              </Box>
            )
          }) as [React.ReactNode, React.ReactNode],
        }))}
      >
        {root.savedStatus && root.savedStatus !== current.status && (
          <Typography variant="caption" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
            {messages.hikeEditor.lifecycleDates}
          </Typography>
        )}
      </EditorComparison>
    </>
  )
}
