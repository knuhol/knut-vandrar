import type { ReactNode } from 'react'

import styles from './HomeContent.module.scss'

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
      {featured && <div>{featured}</div>}
      {children}
      <div>{promotion}</div>
    </div>
  )
}
