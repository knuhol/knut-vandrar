import { Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import messages from '@/admin/messages/en.json'
import type { SectionGroups } from '@/admin/editorStructure'

export function EditorGroup({
  label,
  children,
}: {
  label: SectionGroups[number]['label']
  children: ReactNode
}) {
  return (
    <Stack component="section" aria-label={messages.editor[label]} spacing={1}>
      <Typography component="h2" variant="listingName">
        {messages.editor[label]}
      </Typography>
      {children}
    </Stack>
  )
}
