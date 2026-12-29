import type { ReactNode } from 'react'

import styles from './HomeContent.module.scss'

export function HomeContent({
  featured,
  children,
  promotion,
  recommendations,
}: {
  featured: ReactNode
  children: ReactNode
  promotion: ReactNode
  recommendations?: ReactNode
}) {
  return (
    <div className={styles.stack}>
      {featured && <div>{featured}</div>}
      {children}
      <div className={styles.promotion}>{promotion}</div>
      {recommendations}
    </div>
  )
}
