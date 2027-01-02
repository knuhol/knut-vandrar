import { Stack, Typography } from '@mui/material'
import { LanguageIndicator } from '../LanguageIndicator/LanguageIndicator'
import styles from './PageLocaleIdentity.module.scss'

import type { pageLocaleIdentity } from '@/admin/pageLocale'

export function PageLocaleIdentity({
  identity,
}: {
  identity: NonNullable<ReturnType<typeof pageLocaleIdentity>>
}) {
  return (
    <Stack direction="row" className={styles.identity}>
      <Stack direction="row" className={styles.locale}>
        <LanguageIndicator locale={identity.locale} />
        <Typography color="textSecondary">
          {identity.page} · {identity.language}
        </Typography>
      </Stack>
      <Typography component="code" color="textSecondary" className={styles.code}>
        {identity.pathname}
      </Typography>
    </Stack>
  )
}
