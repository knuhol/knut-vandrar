import type { ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { IconArrowRight } from '@tabler/icons-react'
import styles from './TranslationStatusTransition.module.scss'

import { translationMessages as m } from '@/admin/managedTranslations'

type State = { status: string; flag: ReactNode }

const ARROW_SIZE = 16

export function TranslationStatusTransition({
  saved,
  anticipated,
}: {
  saved: State
  anticipated: State
}) {
  return (
    <Box className={styles.transition}>
      <TranslationState name={m.savedTranslationState} {...saved} />
      <Box component={IconArrowRight} size={ARROW_SIZE} aria-hidden className={styles.arrow} />
      <TranslationState name={m.anticipatedTranslationState} {...anticipated} />
    </Box>
  )
}

function TranslationState({ name, status, flag }: State & { name: string }) {
  return (
    <Stack direction="row" className={styles.identity}>
      {flag}
      <Stack className={styles.status}>
        <Typography variant="caption" color="text.secondary">
          {name}
        </Typography>
        <Typography variant="body2">{status}</Typography>
      </Stack>
    </Stack>
  )
}
