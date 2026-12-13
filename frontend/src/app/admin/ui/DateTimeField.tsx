'use client'

import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FormControlLabel, Radio, RadioGroup, TextField } from '@mui/material'

import { hikeLocalTime, isStoredInstant, resolveLocalTime, utcOffsetLabel } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'

const subscribe = () => () => undefined
const browserTimezone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone
const serverTimezone = () => ''

type DateTimeProps = {
  onMalformed?: (raw: string) => void
  message?: string
  compact?: boolean
  hint?: string
  value: string | null
  original?: string | null
  label: string
  mandatory?: boolean
  required: boolean
  hikeZone?: string
  disabled?: boolean
  onChange: (value: string | null) => void
}

function LocalInput({
  value,
  original = value,
  message,
  compact,
  hint,
  onMalformed,
  label,
  required,
  mandatory = required,
  disabled,
  onChange,
  timezone,
}: DateTimeProps & { timezone: string }) {
  const control = useRef<HTMLInputElement>(null)
  const reported = useRef(value)
  const previous = useRef(value)
  const id = useId()
  const [unreported, setUnreported] = useState<{ owner: string | null; raw: string }>()
  const localDraft = unreported?.owner === value ? unreported.raw : undefined
  const instantValue = value && isStoredInstant(value) ? value : null
  const displayed =
    localDraft ?? (instantValue ? hikeLocalTime(instantValue, timezone) : (value ?? ''))
  const resolution = displayed ? resolveLocalTime(displayed, timezone, original) : undefined
  const choices = resolution?.kind === 'ambiguous' ? resolution.occurrences : undefined
  const selected =
    localDraft === undefined && instantValue
      ? choices?.find(({ instant }) => Date.parse(instant) === Date.parse(instantValue))?.instant
      : undefined
  // A retained gap can become an ordinary wall time when the editor changes the hike zone.
  const resolvedDraft =
    value && !instantValue && resolution?.kind === 'resolved' ? resolution.instant : null

  let problem
  if (resolution?.kind === 'invalid') {
    problem = messages.invalidLocalDateTime
  } else if (resolution?.kind === 'gap') {
    problem = messages.persistence.dst
  } else if (choices && !selected) {
    problem = messages.chooseTimeOffset
  } else {
    problem = ''
  }

  useLayoutEffect(() => {
    const input = control.current
    if (!input) {
      return
    }
    if (previous.current !== value) {
      if (reported.current !== value) {
        input.value = displayed
      }
      previous.current = value
      reported.current = value
    }
    input.setCustomValidity(resolvedDraft ? messages.invalidLocalDateTime : problem)
    if (resolvedDraft && !disabled && reported.current !== resolvedDraft) {
      reported.current = resolvedDraft
      onChange(resolvedDraft)
    }
  }, [value, displayed, problem, resolvedDraft, disabled, onChange])

  function submit(instant: string | null) {
    setUnreported(undefined)
    reported.current = instant
    control.current?.setCustomValidity('')
    onChange(instant)
  }

  function read(input: HTMLInputElement) {
    const raw = input.value
    if (!input.validity.badInput) {
      if (!raw) {
        submit(null)
        return
      }
      const next = resolveLocalTime(raw, timezone, original)
      if (next.kind === 'resolved') {
        submit(next.instant)
        return
      }
    }
    // Keep an incomplete/ambiguous draft inside the usual dirty-state and validation boundary.
    const rejected = raw || 'invalid'
    if (onMalformed) {
      reported.current = rejected
      onMalformed(rejected)
    } else {
      setUnreported({ owner: value, raw: rejected })
    }
  }

  const help =
    problem ||
    message ||
    hint ||
    (!compact && messages.localDateTimeZone.replace('{timezone}', timezone))

  return (
    <TextField
      id={id}
      label={label}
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
      error={Boolean(problem || message)}
      helperText={
        choices ? (
          <>
            <span id={`${id}-offset-label`}>{messages.chooseTimeOffset}</span>
            <RadioGroup
              row
              aria-labelledby={`${id}-label ${id}-offset-label`}
              value={selected ?? ''}
              onChange={(_, instant) => {
                submit(instant)
              }}
            >
              {choices.map(({ instant, offset }) => (
                <FormControlLabel
                  key={instant}
                  value={instant}
                  disabled={disabled}
                  control={<Radio />}
                  label={utcOffsetLabel(offset)}
                />
              ))}
            </RadioGroup>
            {message && message !== problem && message !== messages.chooseTimeOffset && message}
          </>
        ) : (
          help
        )
      }
      slotProps={{
        inputLabel: { shrink: true, required: mandatory },
        formHelperText: { component: 'div' },
        htmlInput: {
          'aria-required': mandatory || undefined,
          step: compact ? 'any' : '0.001',
        },
      }}
      onChange={(event) => {
        read(event.target as HTMLInputElement)
      }}
    />
  )
}

export function DateTimeField(props: DateTimeProps) {
  const { hikeZone, label, required, mandatory = required } = props
  const browserZone = useSyncExternalStore(subscribe, browserTimezone, serverTimezone)
  let invalidZone = false
  if (hikeZone) {
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: hikeZone })
    } catch {
      invalidZone = true
    }
  }
  if (!browserZone || invalidZone) {
    return (
      <TextField
        label={label}
        type="datetime-local"
        value=""
        disabled
        error={invalidZone}
        helperText={invalidZone ? messages.persistence.zone : undefined}
        slotProps={{
          inputLabel: { shrink: true, required: mandatory },
          htmlInput: { 'aria-required': mandatory || undefined },
        }}
      />
    )
  }

  return <LocalInput key={hikeZone} {...props} timezone={hikeZone || browserZone} />
}
