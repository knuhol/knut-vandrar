import type { ReactNode } from 'react'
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

export function PublicBadge({
  status,
  appearance,
  icon,
  children,
}: {
  status?: keyof typeof labels
  appearance: 'standard' | 'inverted' | 'location'
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <span className={styles.badge} data-status={status} data-appearance={appearance}>
      {icon}
      <BadgeLabel>{children}</BadgeLabel>
    </span>
  )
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
    <PublicBadge
      status={status}
      appearance={appearance}
      icon={Icon ? <Icon aria-hidden="true" /> : <LiveIndicator />}
    >
      {t(labels[status])}
    </PublicBadge>
  )
}
