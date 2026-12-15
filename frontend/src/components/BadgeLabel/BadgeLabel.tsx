import type { ReactNode } from 'react'

import styles from './BadgeLabel.module.scss'

export function BadgeLabel({
  children,
  ariaHidden,
}: {
  children: ReactNode
  ariaHidden?: boolean
}) {
  return (
    <span className={styles.label} aria-hidden={ariaHidden}>
      {children}
    </span>
  )
}
