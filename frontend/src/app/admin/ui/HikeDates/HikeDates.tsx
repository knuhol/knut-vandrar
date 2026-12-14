import { useContext } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { IconCalculator, IconClock } from '@tabler/icons-react'
import {
  HikeAutomation,
  HikeAutomationIndicator,
} from '../HikeAutomationIndicator/HikeAutomationIndicator'
import { EditorComparison } from '../EditorComparison/EditorComparison'
import { DateTimeField } from '../DateTimeField'
import { usableInputWidth } from '../adminFormLayout'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './HikeDates.module.scss'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { requiredHikeDates } from '@/admin/hikeWorkflow'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import { record, text, type Schema, type Json } from '@/admin/resources'
import { fieldChange } from '@/admin/persistence'
import messages from '@/admin/messages/en.json'

export function HikeDates({
  schema,
  issues,
  value,
  baseline,
  root,
  onChange,
  showAutomation = false,
}: {
  showAutomation?: boolean
  issues?: Record<string, string>
  schema: Schema
  value: Json
  baseline?: Json
  root: FieldContext
  onChange: (value: Json) => void
}) {
  const current = record(value)
  const pendingWands = useContext(HikeAutomation)?.dirtyFields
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
      {!formatter && <FieldHelp>{messages.hikeImport.resolveTimeZone}</FieldHelp>}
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
                  <Stack direction="row" className={styles.heading}>
                    <IconCalculator size={15} aria-label={messages.editor.savedDuration} />
                    <Typography className={styles.headingLabel}>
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

            let displayDate
            if (timestamp && Number.isFinite(Date.parse(timestamp))) {
              displayDate = formatter?.format(new Date(timestamp)) ?? timestamp
            } else if (future) {
              if (bound === 'start') {
                displayDate = messages.hikeEditor.awaitingStart
              } else {
                displayDate = messages.hikeEditor.awaitingFinish
              }
            } else {
              displayDate = messages.editor.noneRecorded
            }

            return applies ? (
              <Box
                key={key}
                data-field={key}
                data-admin-field-dirty={
                  pendingWands?.has(key) ||
                  fieldChange(current[key], record(baseline)[key])['data-admin-field-dirty']
                }
                className={styles.dateField}
              >
                <DateTimeField
                  compact
                  label={messages.editor.fieldNames[key]}
                  value={timestamp || null}
                  original={text(record(baseline)[key]) || null}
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
              </Box>
            ) : (
              <Box
                key={key}
                data-comparison-read-only
                className={styles.readOnly}
                data-future={future || undefined}
              >
                {future && <IconClock size={15} aria-hidden className={styles.clock} />}
                <Typography color="text.secondary" className={styles.date}>
                  <span
                    title={
                      formatter
                        ? messages.hikeImport.dateReadOnly
                        : messages.hikeImport.resolveTimeZone
                    }
                  >
                    {displayDate}
                  </span>
                </Typography>
              </Box>
            )
          }) as [React.ReactNode, React.ReactNode],
        }))}
      >
        {root.savedStatus && root.savedStatus !== current.status && (
          <Typography variant="caption" color="text.secondary" className={styles.duration}>
            {messages.hikeEditor.lifecycleDates}
          </Typography>
        )}
      </EditorComparison>
    </>
  )
}
