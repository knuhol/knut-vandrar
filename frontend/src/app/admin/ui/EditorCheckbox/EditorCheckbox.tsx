import { Checkbox, FormControlLabel, type CheckboxProps } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './EditorCheckbox.module.scss'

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
      control={<Checkbox checked={checked} onChange={onChange} className={styles.control} />}
      className={styles.field}
      slotProps={{ typography: { className: styles.label } }}
    />
  )
}
