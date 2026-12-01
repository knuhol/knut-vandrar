import type { ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import type { Locale } from '@/i18n/routing'

export function LocalizedField({
  label,
  render,
}: {
  label: string
  render: (locale: Locale) => ReactNode
}) {
  return (
    <Stack component="fieldset" gap={1} sx={{ minWidth: 0, m: 0, p: 0, border: 0 }}>
      <Typography component="legend" variant="subtitle2">
        {label}
      </Typography>
      {(['en', 'sv', 'cs'] as const).map((locale) => (
        <Box key={locale} sx={{ '& .MuiTextField-root': { width: '100%' } }}>
          {render(locale)}
        </Box>
      ))}
    </Stack>
  )
}
