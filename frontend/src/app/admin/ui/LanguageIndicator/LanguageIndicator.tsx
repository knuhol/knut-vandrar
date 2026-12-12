import { Box, Tooltip } from '@mui/material'
import styles from './LanguageIndicator.module.scss'

import messages from '@/admin/messages/en.json'
import { Flag, languageCountries } from '@/components/Flag/Flag'
import type { Locale } from '@/i18n/routing'

export function LanguageIndicator({
  locale,
  tooltip = true,
}: {
  locale: Locale
  tooltip?: boolean
}) {
  const label = messages.entityList.languages[locale]
  const flag = (
    <Box component="span" className={styles.flag}>
      <Flag country={languageCountries[locale]} label={label} />
    </Box>
  )

  return tooltip ? (
    <Tooltip title={label} describeChild>
      {flag}
    </Tooltip>
  ) : (
    flag
  )
}
