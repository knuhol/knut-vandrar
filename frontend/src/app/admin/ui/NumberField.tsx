import { useLayoutEffect, useRef } from 'react'
import { InputAdornment, TextField } from '@mui/material'
import { type Json } from '@/admin/resources'

// Browsers expose a partially typed exponent or sign as an empty value with badInput.
// Leave the native editing buffer mounted. Only assign to it for an external change.
export function NumberField({
  value,
  onChange,
  label,
  required,
  mandatory = required,
  error,
  help,
  min,
  max,
  integer,
  unit,
  disabled,
  reportSameValue,
}: {
  value: Json
  onChange: (next: number | 'invalid' | null) => void
  label: string
  mandatory?: boolean
  required: boolean
  error?: string
  help?: string
  min?: number
  max?: number
  integer: boolean
  unit?: string
  disabled?: boolean
  reportSameValue?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const reported = useRef(value)
  useLayoutEffect(() => {
    if (input.current && value !== reported.current) {
      input.current.value = typeof value === 'number' ? String(value) : ''
      reported.current = value
    }
  }, [value])
  function read(control: HTMLInputElement) {
    let next: number | 'invalid' | null
    if (control.validity.badInput) {
      next = 'invalid'
    } else if (control.value === '') {
      next = null
    } else {
      next = control.valueAsNumber
    }

    reported.current = next
    onChange(next)
  }

  return (
    <TextField
      type="number"
      disabled={disabled}
      inputRef={input}
      label={label}
      required={required}
      error={Boolean(error)}
      helperText={error || help}
      defaultValue={typeof value === 'number' ? value : ''}
      slotProps={{
        inputLabel: { shrink: true, required: mandatory },
        input: {
          ...(unit && { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }),
        },
        htmlInput: {
          'aria-required': mandatory || required || undefined,
          min,
          max,
          step: integer ? 1 : 'any',
        },
      }}
      onInput={(event) => {
        const element = event.target as HTMLInputElement
        if (
          element.validity.badInput ||
          (reportSameValue && element.valueAsNumber === reported.current)
        ) {
          read(element)
        }
      }}
      onChange={(event) => {
        read(event.target as HTMLInputElement)
      }}
    />
  )
}
