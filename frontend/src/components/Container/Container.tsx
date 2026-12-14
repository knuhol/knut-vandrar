import type { ReactNode } from 'react'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './Container.module.scss'

export function Container({
  children,
  gutter = 'standard',
}: UIComponentProps<{ children: ReactNode; gutter?: 'standard' | 'wide' }>) {
  return <div className={`${styles.container} ${styles[gutter]}`}>{children}</div>
}
