'use client'

import { useTranslations } from 'next-intl'
import { IconCheck } from '@tabler/icons-react'

import styles from './HikeCard.module.css'

export function HikeSelectionLabel({ id, hidden }: { id?: string; hidden?: boolean }) {
  const t = useTranslations('Site.hikeCollection')

  return (
    <span id={id} className={styles.selection} hidden={hidden}>
      <IconCheck className="size-4.5 shrink-0" aria-hidden="true" />
      {t('mapSelected')}
    </span>
  )
}
