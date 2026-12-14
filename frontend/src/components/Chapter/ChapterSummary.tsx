import type { ReactNode } from 'react'

import styles from './Chapter.module.scss'

export function ChapterSummary({ children }: { children?: ReactNode }) {
  return (
    <summary>
      {children}
      <span className={styles.chapterArrow} data-disclosure-arrow aria-hidden="true" />
    </summary>
  )
}
