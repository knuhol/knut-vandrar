import { useTranslations } from 'next-intl'
import { IconCalendar, IconCheck, IconFilePencil, IconFlag, IconRoute } from '@tabler/icons-react'

import styles from './PublicHikeStatus.module.scss'
import { BadgeLabel } from '@/components/BadgeLabel/BadgeLabel'

import { LiveIndicator } from '@/components/LiveIndicator/LiveIndicator'

const labels = {
  draft: 'hikeDraft',
  planned: 'planned',
  ongoing: 'ongoing',
  completed: 'completed',
  aborted: 'aborted',
  live: 'hikeLiveBadge',
} as const

const icons = {
  draft: IconFilePencil,
  planned: IconCalendar,
  ongoing: IconRoute,
  completed: IconCheck,
  aborted: IconFlag,
}

export function PublicHikeStatus({
  status,
  appearance = 'standard',
}: {
  status: keyof typeof labels
  appearance?: 'standard' | 'inverted'
}) {
  const t = useTranslations('Site')
  const Icon = status === 'live' ? undefined : icons[status]

  return (
    <span className={styles.badge} data-status={status} data-appearance={appearance}>
      {Icon ? <Icon className={styles.icon} aria-hidden="true" /> : <LiveIndicator />}
      <BadgeLabel>{t(labels[status])}</BadgeLabel>
    </span>
  )
}
