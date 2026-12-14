import type { ReactNode } from 'react'

import styles from './TrailFooter.module.scss'

export function TrailFooter({ children }: { children: ReactNode }) {
  return <div className={styles.surface}>{children}</div>
}
