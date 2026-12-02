import { Box, Stack, Typography } from '@mui/material'

import { WordmarkArtwork, wordmarkViewBox } from '@/brand/WordmarkArtwork'
import messages from '@/admin/messages/en.json'

const monochrome = { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' }

export function AdminBranding({ surface }: { surface: 'navigation' | 'login' }) {
  return (
    <Stack alignItems="center" gap={1.5} data-admin-branding={surface}>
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
      <Typography
        component={surface === 'login' ? 'h1' : 'p'}
        variant="body2"
        color="text.secondary"
        align="center"
      >
        {messages.administration}
      </Typography>
    </Stack>
  )
}
