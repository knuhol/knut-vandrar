import type { ReactNode } from 'react'

import type { HikeSectionId } from '../hikeSections'
import styles from './HikeSection.module.scss'

import { Heading } from '@/components/Heading/Heading'

export function HikeSection({
  id,
  title,
  meta,
  introduction,
  beforeTitle,
  children,
  as: Tag = 'section',
  heading = 'visible',
}: {
  id: HikeSectionId
  title: string
  meta?: ReactNode
  introduction?: string
  beforeTitle?: ReactNode
  children: ReactNode
  as?: 'section' | 'article'
  heading?: 'visible' | 'hidden' | 'prominent'
}) {
  return (
    <Tag id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <div className={heading === 'hidden' ? 'visually-hidden' : styles.heading}>
        <div className={styles.titleRow}>
          <div className={styles.title}>
            {beforeTitle && <div className={styles.beforeTitle}>{beforeTitle}</div>}
            <Heading
              as="h2"
              id={`${id}-title`}
              variant={heading === 'prominent' ? 'section' : 'subsection'}
              tone="brand"
            >
              {title}
            </Heading>
          </div>
          {meta && <div className={styles.meta}>{meta}</div>}
        </div>
        {introduction && (
          <p className={id === 'story' ? styles.tagline : styles.introduction}>{introduction}</p>
        )}
      </div>
      {children}
    </Tag>
  )
}
