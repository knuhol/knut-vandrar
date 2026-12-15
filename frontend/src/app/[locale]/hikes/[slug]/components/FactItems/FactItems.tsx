import { useFormatter } from 'next-intl'

import type { ReactNode } from 'react'

import { FactTag } from '../FactTag/FactTag'
import styles from './FactItems.module.scss'
import badge from '@/styles/badgeLabel.module.scss'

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
          <FactTag
            adornment={
              <span className={styles.quantity}>
                {item.count !== undefined && (
                  <>
                    <span className={`${styles.count} ${badge.label}`}>
                      {format.number(item.count)}
                    </span>
                    <span className={`${styles.count} ${badge.label}`}>×</span>
                  </>
                )}
                <span className={styles.icon} aria-hidden="true">
                  {item.icon}
                </span>
              </span>
            }
          >
            {item.label}
          </FactTag>
        </li>
      ))}
    </ul>
  )
}
