'use client'

import { useId } from 'react'
import { Button, FormControl, Stack, ToggleButton } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import { FieldHelp } from './FieldHelp'
import { pixels } from './adminFormLayout'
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
      <Stack spacing={1}>
        <Stack
          direction="row"
          sx={{
            flexWrap: 'wrap',
            gap: pixels(monthGap),
            '& > button': {
              width: pixels(monthWidth),
              height: 'var(--admin-field-height)',
              p: 0,
            },
          }}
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
            sx={{ display: enabled ? 'none' : undefined }}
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
            sx={{ display: enabled ? undefined : 'none' }}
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
