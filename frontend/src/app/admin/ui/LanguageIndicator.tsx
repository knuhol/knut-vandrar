import { Box, Typography } from '@mui/material'

import messages from '@/admin/messages/en.json'
import type { Locale } from '@/i18n/routing'

const flags = { sv: '🇸🇪', en: '🇬🇧', cs: '🇨🇿' } satisfies Record<Locale, string>

export function LanguageIndicator({ locale }: { locale: Locale }) {
  return (
    <Typography
      component="span"
      variant="listingRelationship"
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{
          display: 'inline-grid',
          placeItems: 'center',
          width: '1.5em',
          height: '1.25em',
          flexShrink: 0,
          lineHeight: 1,
        }}
      >
        {flags[locale]}
      </Box>
      {messages.entityList.languages[locale] || locale}
    </Typography>
  )
}
