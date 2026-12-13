import { Box, Stack, Typography } from '@mui/material'
import styles from './AdminBranding.module.scss'

import { WordmarkArtwork, WORDMARK_VIEW_BOX } from '@/brand/WordmarkArtwork'
import messages from '@/admin/messages/en.json'

const monochrome = { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' }

export function AdminBranding({ surface }: { surface: 'navigation' | 'login' | 'compact' }) {
  const compact = surface === 'compact'

  return (
    <Stack
      data-admin-branding={surface}
      className={styles.brand}
      data-compact={compact || undefined}
    >
      <Box
        component="svg"
        viewBox={WORDMARK_VIEW_BOX}
        role="img"
        aria-label={messages.knutVandrar}
        className={styles.wordmark}
        data-login={surface === 'login' || undefined}
      >
        <WordmarkArtwork colors={monochrome} />
      </Box>
      {!compact && (
        <Typography
          component={surface === 'login' ? 'h1' : 'p'}
          variant="body2"
          color="text.secondary"
          align="center"
        >
          {messages.administration}
        </Typography>
      )}
    </Stack>
  )
}
