'use client'

import { Alert, AlertTitle, Box, type AlertColor } from '@mui/material'
import type { ReactNode } from 'react'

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
    <Alert severity={severity} action={action} sx={{ whiteSpace: 'pre-wrap' }}>
      {title && <AlertTitle>{title}</AlertTitle>}
      {json ? (
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 2,
            bgcolor: 'background.paper',
            borderRadius: 1,
            fontFamily: 'monospace',
            fontSize: (theme) => theme.typography.body2.fontSize,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            overflowX: 'auto',
          }}
        >
          <code>{json}</code>
        </Box>
      ) : (
        message
      )}
      {children}
    </Alert>
  )
}
