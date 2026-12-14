import { Paper, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import styles from './DeveloperPanel.module.scss'
import { replayIcons } from '@/hiking/replay'

export function DeveloperPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper
      data-developer
      component="section"
      aria-label={title}
      variant="outlined"
      className={styles.panel}
    >
      <Stack className={styles.content}>
        <Stack direction="row" className={styles.heading}>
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
