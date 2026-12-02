import { Stack, Typography } from '@mui/material'

import { LanguageIndicator } from './LanguageIndicator'
import type { pageLocaleIdentity } from '@/admin/pageLocale'

export function PageLocaleIdentity({
  identity,
}: {
  identity: NonNullable<ReturnType<typeof pageLocaleIdentity>>
}) {
  return (
    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
      <Stack direction="row" alignItems="center">
        <LanguageIndicator locale={identity.locale} />
        <Typography color="text.secondary">
          {identity.page} · {identity.language}
        </Typography>
      </Stack>
      <Typography component="code" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {identity.pathname}
      </Typography>
    </Stack>
  )
}
