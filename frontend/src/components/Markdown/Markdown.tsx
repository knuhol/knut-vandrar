import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { Chapter } from '../Chapter/Chapter'
import { ChapterSummary } from '../Chapter/ChapterSummary'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './Markdown.module.scss'
import { collapsibleSections } from './collapsibleSections'

const variants = {
  rich: styles.prose,
  article: `${styles.prose} ${styles.article}`,
}

export function Markdown({
  children,
  variant = 'rich',
}: UIComponentProps<{
  children: string
  variant?: keyof typeof variants
}>) {
  return (
    <div className={variants[variant]}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[collapsibleSections, { chapterLevel: variant === 'article' ? 3 : 2 }]]}
        components={{
          details: ({ children: content }) => <Chapter>{content}</Chapter>,
          summary: ({ children: content }) => <ChapterSummary>{content}</ChapterSummary>,
          table: ({ children: content }) => (
            <div className={styles.tableScroll}>
              <table>{content}</table>
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
