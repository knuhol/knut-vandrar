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
  compact = false,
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
  compact?: boolean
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
    const next = control.validity.badInput
      ? 'invalid'
      : control.value === ''
        ? null
        : control.valueAsNumber
    reported.current = next
    onChange(next)
  }
  return (
    <TextField
      type="number"
      size="small"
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
          ...(compact && { sx: { width: 'min(11rem, 100%)' } }),
        },
        htmlInput: {
          min,
          max,
          step: integer ? 1 : 'any',
        },
      }}
      onInput={(event) => {
        const element = event.target as HTMLInputElement
        if (element.validity.badInput) {
          read(element)
        }
      }}
      onChange={(event) => {
        read(event.target as HTMLInputElement)
      }}
    />
  )
}
