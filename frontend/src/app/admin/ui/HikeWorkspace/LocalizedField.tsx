import type { ReactNode } from 'react'
import { Stack, Typography } from '@mui/material'
import { EditorFieldRow } from '../EditorFieldRow'
import { routing, type Locale } from '@/i18n/routing'

export const inlineTranslationLocales: readonly Locale[] = [
  'en',
  ...routing.locales.filter((locale) => locale !== 'en'),
]

export function LocalizedField({
  label,
  render,
  renderLabelAdornment,
}: {
  label: string
  render: (locale: Locale) => ReactNode
  renderLabelAdornment?: (locale: Locale) => ReactNode
}) {
  return (
    <Stack component="fieldset" gap={1} sx={{ minWidth: 0, m: 0, p: 0, border: 0 }}>
      <Typography component="legend" variant="subtitle2">
        {label}
      </Typography>
      {inlineTranslationLocales.map((locale) => (
        <EditorFieldRow compact key={locale} labelAdornment={renderLabelAdornment?.(locale)}>
          {render(locale)}
        </EditorFieldRow>
      ))}
    </Stack>
  )
}
