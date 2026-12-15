'use client'

import { useTranslations } from 'next-intl'
import { IconCheck } from '@tabler/icons-react'

import styles from './HikeCard.module.scss'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

export function HikeSelectionLabel({ id, hidden }: { id?: string; hidden?: boolean }) {
  const t = useTranslations('Site.hikeCollection')

  return (
    <span id={id} className={styles.selection} hidden={hidden}>
      <IconCheck className={styles.selectionIcon} aria-hidden="true" />
      <BadgeLabel>{t('mapSelected')}</BadgeLabel>
    </span>
  )
}
