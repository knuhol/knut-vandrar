import { useTranslations } from 'next-intl'

import type { HikeSummary } from '@/api/hikes'

const colors = {
  draft: 'bg-live-position text-cream',
  completed: 'bg-forest text-cream',
  planned: 'bg-beige text-ink',
  ongoing: 'bg-orange text-ink',
  aborted: 'bg-muted text-cream',
}

export function HikeStatus({ status }: { status: HikeSummary['status'] | 'draft' }) {
  const t = useTranslations('Site')

  return (
    <span
      className={`inline-flex rounded-full px-3.25 py-1 font-statistic text-sm font-bold ${colors[status]}`}
    >
      {t(status === 'draft' ? 'hikeDraft' : status)}
    </span>
  )
}
