import type { ReactNode } from 'react'
import { Stack, Typography } from '@mui/material'
import { EditorFieldRow } from '../EditorFieldRow'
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
        <EditorFieldRow compact key={locale}>
          {render(locale)}
        </EditorFieldRow>
      ))}
    </Stack>
  )
}
