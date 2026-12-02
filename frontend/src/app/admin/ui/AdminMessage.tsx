'use client'

import { Alert, AlertTitle, Box, type AlertColor } from '@mui/material'
import type { ReactNode } from 'react'

import { persistenceFeedbackSx } from '@/admin/palette'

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
  persistence,
}: {
  message?: string
  title?: string
  children?: ReactNode
  severity?: AlertColor
  persistence?: 'saved' | 'failed'
}) {
  const json = formattedJson(message)
  return (
    <Alert
      severity={severity}
      sx={{
        ...(persistence && persistenceFeedbackSx(persistence)),
        minWidth: 0,
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-wrap',
        '& .MuiAlert-message': { minWidth: 0, width: '100%' },
      }}
    >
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
