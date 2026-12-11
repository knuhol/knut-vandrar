import { IconRoute, IconArrowUpRight } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { FactItems } from './FactItems'
import { AccommodationOptions } from './AccommodationOptions'
import { HikeAchievements } from './HikeAchievements'
import { HikeSection } from './HikeSection/HikeSection'
import { SupportedIcon } from '@/icons/SupportedIcon'

import { Heading } from '@/components/Heading/Heading'
import type { HikeDetails } from '@/hiking/details'
import type { Hike } from '@/api/hikes'

export function hasHikeJourney(details: HikeDetails) {
  return Boolean(
    details.tags.length > 0 ||
    details.namedRoute ||
    details.stages ||
    details.achievements.length > 0 ||
    details.overnights.some((stay) => stay.count > 0),
  )
}

export function HikeJourney({
  details,
  status,
  more,
}: {
  details: HikeDetails
  status: Hike['status']
  more?: ReactNode
}) {
  const t = useTranslations('Site.journey')
  const overnights = details.overnights.filter((stay) => stay.count > 0)
  const hasAchievements = details.achievements.length > 0
  const routeItems = [
    ...details.tags.map((tag) => ({
      id: tag.id,
      label: tag.name,
      icon: <SupportedIcon icon={tag.icon} />,
    })),
    ...(details.stages
      ? [
          {
            id: 'stages',
            label:
              details.stages.start === details.stages.end
                ? t('singleStage', { number: details.stages.start })
                : t('stages', { from: details.stages.start, to: details.stages.end }),
            icon: <IconRoute />,
          },
        ]
      : []),
  ]

  if (!hasHikeJourney(details)) {
    return null
  }

  return (
    <HikeSection id="journey" title={t('title')} heading="hidden">
      <div className="grid items-start gap-8 tablet:grid-cols-2 desktop:grid-cols-3">
        {(routeItems.length > 0 || details.namedRoute) && (
          <div>
            <div className="mb-heading-copy">
              <Heading as="h3" tone="brand">
                {t('route')}
              </Heading>
            </div>
            {routeItems.length > 0 && <FactItems items={routeItems} />}
            {details.namedRoute && (
              <p className="mt-4 text-base font-semibold text-forest">
                {details.namedRoute.url ? (
                  <a
                    className="link-dotted inline-flex items-center gap-1.5"
                    href={details.namedRoute.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {details.namedRoute.name ?? details.namedRoute.url}
                    <IconArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  details.namedRoute.name
                )}
              </p>
            )}
          </div>
        )}
        {overnights.length > 0 && (
          <div>
            <div className="mb-heading-copy">
              <Heading as="h3" tone="brand">
                {t(status === 'planned' ? 'plannedNights' : 'overnights')}
              </Heading>
            </div>
            <AccommodationOptions options={overnights} />
          </div>
        )}
        {hasAchievements && (
          <div className="min-w-0">
            <HikeAchievements details={details} status={status} />
          </div>
        )}
      </div>
      {more && <div className="mt-copy-action">{more}</div>}
    </HikeSection>
  )
}
