import { Typography } from '@mui/material'
import type { ReactNode } from 'react'

import { EditorSectionList } from './EditorSections'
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
    <EditorSectionList as="section" aria-label={messages.editor[label]}>
      <Typography component="h2" variant="listingName">
        {messages.editor[label]}
      </Typography>
      {children}
    </EditorSectionList>
  )
}
