import { memo } from 'react'
import { Box } from '@mui/material'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import styles from './AdminMarkdownContent.module.scss'

const markdownPlugins = [remarkGfm]

export const AdminMarkdownContent = memo(function AdminMarkdownContent({
  value,
}: {
  value: string
}) {
  return (
    <Box className={styles.content}>
      <ReactMarkdown remarkPlugins={markdownPlugins}>{value}</ReactMarkdown>
    </Box>
  )
})
