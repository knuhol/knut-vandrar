import { useTranslations } from 'next-intl'

import { FactTag } from './FactTag'

import { SupportedIcon } from '@/icons/SupportedIcon'
import { Heading } from '@/components/Heading/Heading'
import type { HikeDetails } from '@/hiking/details'
import type { Hike } from '@/api/hikes'

export function HikeAchievements({
  details,
  status,
}: {
  details: HikeDetails
  status: Hike['status']
}) {
  const t = useTranslations('Site.achievements')
  const isActive = status === 'planned' || status === 'ongoing'
  const items = details.achievements

  if (items.length === 0) {
    return null
  }

  return (
    <section>
      <div className="mb-heading-copy">
        <Heading as="h3" tone="brand">
          {t('title')}
        </Heading>
        {isActive && <p className="mt-1 text-sm text-muted">{t('goals')}</p>}
      </div>
      <ul className="flex flex-wrap items-start gap-2">
        {items.map(({ id, title, description, icon }) => (
          <li key={id} className="max-w-full">
            <FactTag kind="milestone">
              <SupportedIcon
                icon={icon}
                className="size-5 shrink-0 text-orange-dark"
                aria-hidden="true"
              />
              <span className="min-w-0">
                {title}
                {description && (
                  <span className="mt-1 block text-xs font-normal text-muted">{description}</span>
                )}
              </span>
            </FactTag>
          </li>
        ))}
      </ul>
    </section>
  )
}
