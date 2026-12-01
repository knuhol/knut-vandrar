import { Box, Tooltip } from '@mui/material'

import messages from '@/admin/messages/en.json'
import { Flag, languageCountries } from '@/components/Flag/Flag'
import type { Locale } from '@/i18n/routing'

export function LanguageIndicator({ locale }: { locale: Locale }) {
  const label = messages.entityList.languages[locale]

  return (
    <Tooltip title={label} describeChild>
      <Box
        component="span"
        sx={(theme) => ({
          display: 'inline-block',
          width: theme.spacing(2.5),
          height: theme.spacing(2.5),
          marginInlineEnd: theme.spacing(0.75),
          flexShrink: 0,
          position: 'relative',
          zIndex: 2,
        })}
      >
        <Flag country={languageCountries[locale]} label={label} />
      </Box>
    </Tooltip>
  )
}
