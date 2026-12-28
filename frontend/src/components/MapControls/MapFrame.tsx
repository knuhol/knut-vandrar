import type { ReactNode, Ref } from 'react'

import styles from './MapFrame.module.scss'

export function MapFrame({
  children,
  ref,
  id,
  layout = 'route',
}: {
  children: ReactNode
  ref?: Ref<HTMLDivElement>
  id?: string
  layout?: 'route' | 'viewport' | 'location'
}) {
  return (
    <div
      ref={ref}
      id={id}
      data-header-backdrop={layout === 'viewport' ? '' : undefined}
      className={`${styles.frame} ${styles[layout]}`}
    >
      {children}
    </div>
  )
}
