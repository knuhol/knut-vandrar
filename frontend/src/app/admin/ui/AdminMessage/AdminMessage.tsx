'use client'

import { Alert, AlertTitle, Box, type AlertColor } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './AdminMessage.module.scss'

function formattedJson(message: string): string | undefined {
  try {
    const value: unknown = JSON.parse(message)
    return JSON.stringify(value, null, 2)
  } catch {
    return undefined
  }
}

export function AdminMessage({
  message = '',
  title,
  children,
  severity = 'info',
  action,
}: {
  message?: string
  title?: string
  children?: ReactNode
  severity?: AlertColor
  action?: ReactNode
}) {
  const json = formattedJson(message)
  return (
    <Alert severity={severity} action={action} className={styles.alert}>
      {title && <AlertTitle>{title}</AlertTitle>}
      {json ? (
        <Box component="pre" className={styles.details}>
          <code>{json}</code>
        </Box>
      ) : (
        message
      )}
      {children}
    </Alert>
  )
}
