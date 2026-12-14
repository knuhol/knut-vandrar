import { FormHelperText, type FormHelperTextProps } from '@mui/material'
import styles from './FieldHelp.module.scss'

export function FieldHelp({ disabled = false, ...props }: Omit<FormHelperTextProps, 'sx'>) {
  return (
    <FormHelperText
      disabled={disabled}
      {...props}
      className={[styles.helper, props.className].filter(Boolean).join(' ')}
    />
  )
}
