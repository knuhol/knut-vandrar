import { Stack } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './FieldShell.module.scss'

export function FieldShell({ children }: { children: ReactNode }) {
  return (
    <Stack component="main" className={styles.shell}>
      {children}
    </Stack>
  )
}
