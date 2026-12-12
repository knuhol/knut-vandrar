'use client'

import { useId } from 'react'
import { Button, FormControl, Stack, ToggleButton } from '@mui/material'

import { EditorActionRow } from '../EditorActions/EditorActions'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './MonthField.module.scss'

import messages from '@/admin/messages/en.json'
import type { Json } from '@/admin/resources'

const monthWidth = 44
const monthGap = 4
export const monthRowWidth = messages.monthNames.length * (monthWidth + monthGap) - monthGap

export function MonthField({
  value,
  error,
  onChange,
}: {
  value: Json
  error?: string
  onChange: (value: Json) => void
}) {
  const helpId = useId()
  const enabled = Array.isArray(value)
  const selected = enabled
    ? value.filter((month): month is number => typeof month === 'number')
    : []
  const empty = enabled && selected.length === 0

  return (
    <FormControl error={Boolean(error)}>
      <Stack spacing={1} useFlexGap>
        <Stack
          direction="row"
          className={styles.months}
          role="group"
          aria-label={messages.hikingMonthsLabel}
          aria-describedby={helpId}
        >
          {messages.monthNames.map((month, index) => {
            const number = index + 1
            const active = selected.includes(number)
            return (
              <ToggleButton
                key={month.full}
                value={number}
                selected={active}
                disabled={!enabled}
                aria-label={month.full}
                color="primary"
                onChange={() => {
                  onChange(
                    active
                      ? selected.filter((item) => item !== number)
                      : [...selected, number].sort((a, b) => a - b),
                  )
                }}
              >
                {month.short}
              </ToggleButton>
            )
          })}
        </Stack>
        <FieldHelp id={helpId} role={error ? 'alert' : undefined}>
          {error ||
            (!enabled
              ? messages.monthsNotSpecified
              : empty
                ? messages.selectHikingMonths
                : messages.hikingMonthsHelp)}
        </FieldHelp>
        <EditorActionRow inline>
          <Button
            variant="outlined"
            className={styles.selected}
            data-enabled={enabled || undefined}
            onClick={() => {
              onChange([])
            }}
          >
            {messages.add}
            {messages.hikingMonthsLabel}
          </Button>
          <Button
            variant="outlined"
            color="error"
            className={styles.unselected}
            data-enabled={enabled || undefined}
            onClick={() => {
              onChange(null)
            }}
          >
            {messages.remove}
          </Button>
        </EditorActionRow>
      </Stack>
    </FormControl>
  )
}
