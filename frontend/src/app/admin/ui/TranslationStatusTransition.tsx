import type { ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { IconArrowRight } from '@tabler/icons-react'

import { pixels } from './adminFormLayout'
import { translationMessages as m } from '@/admin/managedTranslations'

type State = { status: string; flag: ReactNode }

const arrowSize = 16
const columnGap = 6
const centerTrack = arrowSize + 2 * columnGap

export function TranslationStatusTransition({
  saved,
  anticipated,
}: {
  saved: State
  anticipated: State
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: `min(12.5rem, calc((100% - ${pixels(centerTrack)}) / 2)) ${pixels(arrowSize)} minmax(0, 1fr)`,
        columnGap: pixels(columnGap),
        alignItems: 'start',
      }}
    >
      <TranslationState name={m.savedTranslationState} {...saved} />
      <Box
        component={IconArrowRight}
        size={arrowSize}
        aria-hidden
        sx={{ mt: pixels(columnGap), color: 'text.secondary' }}
      />
      <TranslationState name={m.anticipatedTranslationState} {...anticipated} />
    </Box>
  )
}

function TranslationState({ name, status, flag }: State & { name: string }) {
  return (
    <Stack direction="row" gap={0.25} alignItems="flex-start" minWidth={0}>
      {flag}
      <Stack minWidth={0} sx={{ overflowWrap: 'anywhere' }}>
        <Typography variant="caption" color="text.secondary">
          {name}
        </Typography>
        <Typography variant="body2">{status}</Typography>
      </Stack>
    </Stack>
  )
}
