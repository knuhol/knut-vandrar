'use client'

import type { ReactNode } from 'react'

import { HikeSelectionLabel } from './HikeSelectionLabel'
import { useHikeSelection } from './HikeSelection'
import styles from './HikeCard.module.scss'

export function HikeSelectionFrame({ id, children }: { id: string; children: ReactNode }) {
  const selected = useHikeSelection().id === id

  return (
    <div className={styles.selectionFrame} data-map-selected={selected || undefined}>
      {selected && <HikeSelectionLabel />}
      {children}
    </div>
  )
}
