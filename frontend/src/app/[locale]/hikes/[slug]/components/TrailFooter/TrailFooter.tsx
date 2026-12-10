import type { ReactNode } from 'react'

import styles from './TrailFooter.module.css'

export function TrailFooter({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${styles.surface} relative bg-forest-soft py-public-section-mobile tablet:py-section-block`}
    >
      {children}
    </div>
  )
}
