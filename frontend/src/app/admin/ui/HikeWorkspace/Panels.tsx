import { Box, Paper, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function Panels({
  children,
  columns = '1fr 1fr',
}: {
  children: ReactNode
  columns?: string
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0,1fr)', md: columns },
        gap: 1.5,
        '& > *': { minWidth: 0 },
      }}
    >
      {children}
    </Box>
  )
}

export function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: ReactNode
}) {
  return (
    <Paper
      component="section"
      aria-label={title}
      variant="outlined"
      sx={{
        p: { xs: 1.5, lg: 2 },
        minWidth: 0,
        bgcolor: 'color-mix(in srgb, slategray 16%, var(--mui-palette-background-paper))',
        borderInlineStart: '3px solid slategray',
        '& .MuiOutlinedInput-root': {
          bgcolor: 'color-mix(in srgb,var(--mui-palette-background-default) 62%,transparent)',
        },
      }}
    >
      <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1.75, color: 'text.secondary' }}>
        <Icon size={19} aria-hidden />
        <Typography component="h2" variant="subtitle1" fontWeight={600}>
          {title}
        </Typography>
      </Stack>
      <Stack gap={1}>{children}</Stack>
    </Paper>
  )
}
