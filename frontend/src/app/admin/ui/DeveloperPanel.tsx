import { Paper, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { replayIcons } from '@/hiking/replay'

export function DeveloperPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper
      data-developer
      component="section"
      aria-label={title}
      variant="outlined"
      sx={{
        p: 1.5,
        borderInlineStart: '3px solid var(--developer-accent)',
        bgcolor:
          'color-mix(in srgb, var(--developer-accent) 7%, var(--mui-palette-background-paper))',
      }}
    >
      <Stack gap={1}>
        <Stack
          direction="row"
          alignItems="center"
          gap={1}
          sx={{ color: 'var(--developer-accent)' }}
        >
          <replayIcons.developer size={18} aria-hidden />
          <Typography component="h2" variant="subtitle1">
            {title}
          </Typography>
        </Stack>
        {children}
      </Stack>
    </Paper>
  )
}
