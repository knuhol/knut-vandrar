import { useFormatter } from 'next-intl'

import styles from './FactItems.module.scss'
import type { ReactNode } from 'react'

import { FactTag } from '../FactTag/FactTag'

export function FactItems({
  items,
}: {
  items: {
    id: string
    label: string
    icon: ReactNode
    count?: number
  }[]
}) {
  const format = useFormatter()

  return (
    <ul className={styles.items}>
      {items.map((item) => (
        <li key={item.id} className={styles.item}>
          <FactTag>
            <span className={styles.quantity}>
              {item.count !== undefined && (
                <>
                  <span className={styles.count}>{format.number(item.count)}</span>
                  <span className={styles.count}>×</span>
                </>
              )}
              <span className={styles.icon} aria-hidden="true">
                {item.icon}
              </span>
            </span>
            <span className={styles.label}>{item.label}</span>
          </FactTag>
        </li>
      ))}
    </ul>
  )
}
