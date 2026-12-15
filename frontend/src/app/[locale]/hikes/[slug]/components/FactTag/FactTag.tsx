import type { ReactNode } from 'react'

import styles from './FactTag.module.scss'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

export function FactTag({
  children,
  adornment,
  detail,
  state = 'default',
  size = 'default',
  kind = 'fact',
}: {
  children: ReactNode
  adornment?: ReactNode
  detail?: ReactNode
  state?: 'default' | 'selected' | 'muted'
  size?: 'default' | 'month'
  kind?: 'fact' | 'milestone' | 'characteristic' | 'country'
}) {
  return (
    <span className={styles.tag} data-kind={kind} data-size={size} data-state={state}>
      {adornment && <span className={styles.adornment}>{adornment}</span>}
      <span className={styles.body}>
        <span className={styles.labelRow}>
          <BadgeLabel>{children}</BadgeLabel>
        </span>
        {detail}
      </span>
    </span>
  )
}
