import type { ReactNode } from 'react'

import styles from './HomeContent.module.css'

export function HomeContent({
  featured,
  children,
  promotion,
}: {
  featured: ReactNode
  children: ReactNode
  promotion: ReactNode
}) {
  return (
    <div className={styles.stack}>
      {featured && <div className={styles.promotion}>{featured}</div>}
      {children}
      <div className={styles.promotion}>{promotion}</div>
    </div>
  )
}
