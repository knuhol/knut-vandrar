import { Checkbox, FormControlLabel, type CheckboxProps } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './EditorCheckbox.module.scss'

export function EditorCheckbox({
  label,
  checked,
  disabled,
  onChange,
  slotProps,
}: Pick<CheckboxProps, 'checked' | 'disabled' | 'onChange' | 'slotProps'> & { label: ReactNode }) {
  return (
    <FormControlLabel
      label={label}
      disabled={disabled}
      control={
        <Checkbox
          slotProps={slotProps}
          checked={checked}
          onChange={onChange}
          className={styles.control}
        />
      }
      className={styles.field}
      slotProps={{ typography: { className: styles.label } }}
    />
  )
}
