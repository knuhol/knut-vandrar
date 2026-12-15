import Image from 'next/image'
import { useTranslations } from 'next-intl'

import { TranslationNotice } from '../TranslationNotice/TranslationNotice'
import styles from './HikeArticle.module.scss'

import { ChapterControls } from '@/components/Chapter/ChapterControls'
import { Markdown } from '@/components/Markdown/Markdown'
import { Signature } from '@/components/Signature/Signature'
import { authorPortrait } from '@/config/authorPortrait'
import { Link } from '@/i18n/navigation'

type ArticleBody = {
  summary?: string | null
  description?: string | null
}

export function hasHikeArticle({ summary, description }: ArticleBody) {
  return Boolean(summary?.trim() || description?.trim())
}

export function HikeArticle({
  summary,
  description,
  showTranslationNotice,
  legacyTranslationNotice = false,
}: ArticleBody & { showTranslationNotice: boolean; legacyTranslationNotice?: boolean }) {
  const t = useTranslations('Site')
  const hasDescription = Boolean(description?.trim())
  const chapterControls = (
    <div className={styles.chapterControls}>
      <ChapterControls targetId="story" />
    </div>
  )

  return (
    <div className={styles.article}>
      {showTranslationNotice && (
        <div className={styles.notice}>
          <TranslationNotice legacy={legacyTranslationNotice} />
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
          <Link
            href="/about"
            aria-label={t('aboutAuthor')}
            data-link-kind="author-sign-off"
            className={styles.link}
          >
            <Image
              className={styles.portrait}
              src={authorPortrait.src}
              alt=""
              width={30}
              height={30}
            />
            <span className={styles.signature}>
              <Signature variant="firstName" />
            </span>
          </Link>
        </div>
      )}
    </div>
  )
}
