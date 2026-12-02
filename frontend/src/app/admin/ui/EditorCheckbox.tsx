import { Checkbox, FormControlLabel, type CheckboxProps } from '@mui/material'
import type { ReactNode } from 'react'

export function EditorCheckbox({
  label,
  checked,
  disabled,
  onChange,
}: Pick<CheckboxProps, 'checked' | 'disabled' | 'onChange'> & { label: ReactNode }) {
  return (
    <FormControlLabel
      label={label}
      disabled={disabled}
      control={<Checkbox checked={checked} onChange={onChange} sx={{ paddingInlineStart: 0 }} />}
      sx={{ m: 0, alignSelf: 'flex-start', maxWidth: '100%', minWidth: 0 }}
      slotProps={{ typography: { sx: { minWidth: 0, overflowWrap: 'anywhere' } } }}
    />
  )
}
