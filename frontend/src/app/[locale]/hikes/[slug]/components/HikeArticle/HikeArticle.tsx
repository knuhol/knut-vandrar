import { TranslationNotice } from '../TranslationNotice/TranslationNotice'
import styles from './HikeArticle.module.scss'
import { AuthorSignOff } from '@/components/Signature/AuthorSignOff'

import { ChapterControls } from '@/components/Chapter/ChapterControls'
import { Markdown } from '@/components/Markdown/Markdown'

type ArticleBody = {
  summary?: string | null
  description?: string | null
}

export function hasHikeArticle({ summary, description }: ArticleBody) {
  return Boolean(summary?.trim() || description?.trim())
}

export function HikeArticle({ summary, description }: ArticleBody) {
  const hasDescription = Boolean(description?.trim())
  const chapterControls = (
    <div className={styles.chapterControls}>
      <ChapterControls targetId="story" />
    </div>
  )

  return (
    <div className={styles.article}>
      {hasHikeArticle({ summary, description }) && (
        <div className={styles.notice}>
          <TranslationNotice />
        </div>
      )}
      {!hasDescription && chapterControls}
      {summary?.trim() && (
        <div className={hasDescription ? styles.summary : undefined}>
          <Markdown variant="article">{summary}</Markdown>
        </div>
      )}
      {description && hasDescription && (
        <>
          {chapterControls}
          <Markdown variant="article">{description}</Markdown>
        </>
      )}
      {hasHikeArticle({ summary, description }) && (
        <div className={styles.signOff}>
          <AuthorSignOff />
        </div>
      )}
    </div>
  )
}
