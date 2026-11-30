'use client'

import { Alert, Box, type AlertColor } from '@mui/material'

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
  message,
  severity = 'info',
  persistence,
}: {
  message: string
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
    </Alert>
  )
}
