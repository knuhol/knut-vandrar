'use client'

import type { ReactNode } from 'react'

import { HikeSelectionLabel } from './HikeSelectionLabel'
import { useHikeSelection } from './HikeSelection'
import styles from './HikeCard.module.scss'

export function HikeSelectionFrame({
  id,
  labelId,
  children,
}: {
  id: string
  labelId?: string
  children: ReactNode
}) {
  const selected = useHikeSelection().id === id

  return (
    <div className={styles.selectionFrame} data-map-selected={selected || undefined}>
      {selected && <HikeSelectionLabel id={labelId} />}
      {children}
    </div>
  )
}
