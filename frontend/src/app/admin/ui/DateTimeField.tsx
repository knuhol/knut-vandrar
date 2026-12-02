'use client'

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { TextField } from '@mui/material'

import { hikeLocalTime, hikeUtcTime, localDateTime, utcDateTime } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'

const subscribe = () => () => undefined
const browserTimezone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone
const serverTimezone = () => ''

function LocalInput({
  value,
  message,
  compact = false,
  hint,
  onMalformed,
  label,
  labelAdornment,
  required,
  mandatory = required,
  disabled,
  onChange,
  timezone,
  hikeZone,
}: {
  onMalformed?: (raw: string) => void
  message?: string
  compact?: boolean
  hint?: string
  value: string | null
  label: string
  labelAdornment?: React.ReactNode
  mandatory?: boolean
  required: boolean
  disabled: boolean
  onChange: (value: string | null) => void
  hikeZone?: string
  timezone: string
}) {
  const control = useRef<HTMLInputElement>(null)
  const reported = useRef(value)
  const [invalidMessage, setInvalidMessage] = useState(messages.invalidLocalDateTime)
  const [invalidValue, setInvalidValue] = useState<string | null | undefined>()
  const invalid = invalidValue !== undefined && invalidValue === value
  const displayed =
    value && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
      ? hikeZone
        ? hikeLocalTime(value, hikeZone)
        : localDateTime(value)
      : (value ?? '')
  useLayoutEffect(() => {
    if (control.current && reported.current !== value) {
      control.current.value = displayed
      control.current.setCustomValidity('')
      reported.current = value
    }
  }, [value, displayed])
  function read(input: HTMLInputElement) {
    const next = input.value
    const timestamp = next
      ? hikeZone
        ? hikeUtcTime(next, hikeZone)
        : utcDateTime(next)
      : undefined
    const bad = input.validity.badInput || (Boolean(next) && !timestamp)
    const wall = Date.parse(next + 'Z')
    // Native datetime-local supplies a complete valid calendar value before zone conversion.
    const skipped =
      bad &&
      !input.validity.badInput &&
      Number.isFinite(wall) &&
      new Date(wall).toISOString().startsWith(next)
    const problem = skipped ? messages.persistence.dst : messages.invalidLocalDateTime
    setInvalidMessage(problem)
    input.setCustomValidity(bad ? problem : '')
    setInvalidValue(bad ? (onMalformed ? next || 'invalid' : value) : undefined)
    if (bad) {
      reported.current = next || 'invalid'
      onMalformed?.(reported.current)
    } else {
      reported.current = timestamp ?? null
      onChange(reported.current)
    }
  }
  return (
    <TextField
      size={compact ? 'small' : undefined}
      label={
        labelAdornment ? (
          <>
            {label} {labelAdornment}
          </>
        ) : (
          label
        )
      }
      type="datetime-local"
      inputRef={control}
      defaultValue={displayed}
      onInput={(event) => {
        const input = event.target as HTMLInputElement
        if (input.validity.badInput) {
          read(input)
        }
      }}
      required={required}
      disabled={disabled}
      error={invalid || Boolean(message)}
      helperText={
        message ||
        (invalid
          ? invalidMessage
          : hint || (!compact && messages.localDateTimeZone.replace('{timezone}', timezone)))
      }
      slotProps={{
        inputLabel: { shrink: true, required: mandatory },
        htmlInput: {
          'aria-label': labelAdornment ? label : undefined,
          step: compact ? 'any' : '0.001',
        },
      }}
      onChange={(event) => {
        read(event.target as HTMLInputElement)
      }}
    />
  )
}

export function DateTimeField({
  value,
  message,
  compact = false,
  hint,
  onMalformed,
  label,
  labelAdornment,
  required,
  mandatory = required,
  disabled = false,
  hikeZone,
  onChange,
}: {
  onMalformed?: (raw: string) => void
  message?: string
  compact?: boolean
  hint?: string
  value: string | null
  label: string
  labelAdornment?: React.ReactNode
  mandatory?: boolean
  required: boolean
  hikeZone?: string
  disabled?: boolean
  onChange: (value: string | null) => void
}) {
  const timezone = useSyncExternalStore(subscribe, browserTimezone, serverTimezone)
  if (hikeZone) {
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: hikeZone })
    } catch {
      return (
        <TextField
          size={compact ? 'small' : undefined}
          label={
            labelAdornment ? (
              <>
                {label} {labelAdornment}
              </>
            ) : (
              label
            )
          }
          type="datetime-local"
          value=""
          disabled
          error
          helperText={messages.persistence.zone}
          slotProps={{
            inputLabel: { shrink: true, required: mandatory },
            htmlInput: { 'aria-label': labelAdornment ? label : undefined },
          }}
        />
      )
    }
  }
  return timezone ? (
    <LocalInput
      compact={compact}
      key={hikeZone}
      hikeZone={hikeZone}
      timezone={hikeZone || timezone}
      onMalformed={onMalformed}
      message={message}
      hint={hint}
      value={value}
      label={label}
      labelAdornment={labelAdornment}
      required={required}
      mandatory={mandatory}
      disabled={disabled}
      onChange={onChange}
    />
  ) : (
    <TextField
      size={compact ? 'small' : undefined}
      label={
        labelAdornment ? (
          <>
            {label} {labelAdornment}
          </>
        ) : (
          label
        )
      }
      type="datetime-local"
      value=""
      disabled
      slotProps={{
        inputLabel: { shrink: true, required: mandatory },
        htmlInput: { 'aria-label': labelAdornment ? label : undefined },
      }}
    />
  )
}
