import { useLayoutEffect, useRef } from 'react'
import { FormLabel, TextField } from '@mui/material'
import { type Json } from '@/admin/resources'

// Browsers expose a partially typed exponent or sign as an empty value with badInput.
// Leave the native editing buffer mounted. Only assign to it for an external change.
export function NumberField({
  value,
  onChange,
  label,
  labelAdornment,
  required,
  mandatory = required,
  error,
  help,
  min,
  max,
  integer,
}: {
  value: Json
  onChange: (next: number | 'invalid' | null) => void
  label: string
  labelAdornment?: React.ReactNode
  mandatory?: boolean
  required: boolean
  error?: string
  help?: string
  min?: number
  max?: number
  integer: boolean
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
      label={
        labelAdornment ? (
          <>
            <FormLabel component="span" required={mandatory}>
              {label}
            </FormLabel>{' '}
            {labelAdornment}
          </>
        ) : (
          label
        )
      }
      required={required}
      error={Boolean(error)}
      helperText={error || help}
      defaultValue={typeof value === 'number' ? value : ''}
      slotProps={{
        inputLabel: { shrink: true, required: mandatory && !labelAdornment },
        htmlInput: {
          'aria-label': labelAdornment ? label : undefined,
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
