import { Stack } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './EditorFieldset.module.scss'

export function EditorFieldset({
  children,
  disabled,
  spacing = 0,
}: {
  children: ReactNode
  disabled?: boolean
  spacing?: number
}) {
  return (
    <Stack
      component="fieldset"
      disabled={disabled}
      className={styles.fieldset}
      style={{ '--admin-fieldset-gap': spacing }}
    >
      {children}
    </Stack>
  )
}
