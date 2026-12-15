'use client'

import { useTranslations } from 'next-intl'
import { IconCheck } from '@tabler/icons-react'

import styles from './HikeCard.module.scss'
import badge from '@/styles/badgeLabel.module.scss'

export function HikeSelectionLabel({ id, hidden }: { id?: string; hidden?: boolean }) {
  const t = useTranslations('Site.hikeCollection')

  return (
    <span id={id} className={styles.selection} hidden={hidden}>
      <IconCheck className={styles.selectionIcon} aria-hidden="true" />
      <span className={badge.label}>{t('mapSelected')}</span>
    </span>
  )
}
