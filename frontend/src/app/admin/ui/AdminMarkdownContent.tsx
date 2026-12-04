import { memo } from 'react'
import { Box } from '@mui/material'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const markdownPlugins = [remarkGfm]

export const AdminMarkdownContent = memo(function AdminMarkdownContent({
  value,
}: {
  value: string
}) {
  return (
    <Box sx={{ overflowWrap: 'anywhere', '& p + p': { mt: 2 } }}>
      <ReactMarkdown remarkPlugins={markdownPlugins}>{value}</ReactMarkdown>
    </Box>
  )
})
