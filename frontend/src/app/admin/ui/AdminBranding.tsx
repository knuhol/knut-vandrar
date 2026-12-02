import { Box, Stack, Typography } from '@mui/material'

import { WordmarkArtwork, wordmarkViewBox } from '@/brand/WordmarkArtwork'
import messages from '@/admin/messages/en.json'

const monochrome = { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' }

export function AdminBranding({ surface }: { surface: 'navigation' | 'login' | 'compact' }) {
  const compact = surface === 'compact'

  return (
    <Stack
      alignItems="center"
      gap={1.5}
      data-admin-branding={surface}
      sx={compact ? { flex: '0 1 11rem', minWidth: 0 } : undefined}
    >
      <Box
        component="svg"
        viewBox={wordmarkViewBox}
        role="img"
        aria-label={messages.knutVandrar}
        sx={{
          display: 'block',
          color: 'primary.main',
          width: '100%',
          maxWidth: surface === 'login' ? '15rem' : '11rem',
          height: 'auto',
        }}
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
