import { lazy, Suspense, useDeferredValue, useState } from 'react'
import { Box, Button } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import messages from '@/admin/messages/en.json'

const PreviewContent = lazy(async () => {
  const { AdminMarkdownContent } = await import(
    /* webpackChunkName: 'admin-markdown-preview' */ './AdminMarkdownContent'
  )
  return { default: AdminMarkdownContent }
})

function LivePreview({ value }: { value: string }) {
  const preview = useDeferredValue(value)
  return (
    <Suspense fallback={null}>
      <PreviewContent value={preview} />
    </Suspense>
  )
}

export function AdminMarkdownPreview({ value }: { value: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Box sx={{ pt: 1 }}>
      <EditorActionRow inline align="input">
        <Button
          variant="outlined"
          size="medium"
          aria-expanded={open}
          onClick={() => {
            setOpen((current) => !current)
          }}
        >
          {open ? messages.hidePreview : messages.previewMarkdown}
        </Button>
      </EditorActionRow>
      {open && <LivePreview value={value} />}
    </Box>
  )
}
