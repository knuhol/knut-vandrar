import type { ReactNode } from 'react'
import { Typography } from '@mui/material'
import { EditorFieldset } from '../EditorFieldset'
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
    <EditorFieldset spacing={1}>
      <Typography component="legend" variant="subtitle2">
        {label}
      </Typography>
      {inlineTranslationLocales.map((locale) => (
        <EditorFieldRow compact key={locale} labelAdornment={renderLabelAdornment?.(locale)}>
          {render(locale)}
        </EditorFieldRow>
      ))}
    </EditorFieldset>
  )
}
