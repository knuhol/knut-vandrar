import type { ReactNode } from 'react'

import styles from './FactTag.module.scss'

export function FactTag({
  children,
  state = 'default',
  size = 'default',
  kind = 'fact',
}: {
  children: ReactNode
  state?: 'default' | 'selected' | 'muted'
  size?: 'default' | 'month'
  kind?: 'fact' | 'milestone' | 'characteristic' | 'country'
}) {
  return (
    <span className={styles.tag} data-kind={kind} data-size={size} data-state={state}>
      {children}
    </span>
  )
}
