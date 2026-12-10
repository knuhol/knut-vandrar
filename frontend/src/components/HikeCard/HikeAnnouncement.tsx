import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { IconMapPin } from '@tabler/icons-react'

import type { OngoingHike } from '@/api/tracking'
import { coverSourceSet, hikeCoverSources } from '@/api/images'
import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge'
import { ButtonLink } from '@/components/Button'
import { CollageHero } from '@/components/CollageHero/CollageHero'
import { Heading } from '@/components/Heading'
import { responsiveMedia } from '@/config/breakpoints'

// An inline fallback keeps the picture valid without requesting the desktop asset on mobile.
const transparent = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export function HikeAnnouncement({
  slug,
  announcement,
  tone = 'green',
}: {
  slug: string
  announcement: NonNullable<OngoingHike['announcement']>
  tone?: 'green' | 'light'
}) {
  const t = useTranslations('Site')
  const collection = useTranslations('Site.hikeCollection')
  const cover = hikeCoverSources({
    published: !announcement.private_cover,
    cover_sources: announcement.cover_sources,
  })
  const fallback = cover
    ? (cover.thumbnail ??
      [cover.card, cover.mobile, cover.desktop].find((candidate) => candidate !== cover.full))
    : undefined
  const sources = coverSourceSet(cover) || fallback
  const geography = announcement.geographic_label

  return (
    <CollageHero
      tone={tone}
      media={
        sources && (
          <picture>
            <source
              media={responsiveMedia.tablet}
              srcSet={sources}
              sizes={
                tone === 'green'
                  ? responsiveMedia.homeFeatureCover
                  : responsiveMedia.collectionFeatureCover
              }
            />
            <Image
              src={transparent}
              alt=""
              fill
              loading="eager"
              fetchPriority="high"
              className="object-cover"
              unoptimized
            />
          </picture>
        )
      }
    >
      <div className="grid min-h-status-height items-center">
        <HikeLiveBadge
          slug={slug}
          showDeparture={false}
          appearance={tone === 'green' ? 'inverted' : 'standard'}
        />
      </div>
      <Heading as="h2" tone={tone === 'green' ? 'inverse' : 'brand'}>
        {collection('ongoingAnnouncement')}
      </Heading>
      <p className="text-xl font-semibold">{announcement.title}</p>
      {geography && (
        <p className="flex items-center gap-2 text-sm">
          <IconMapPin className="size-4 shrink-0" aria-hidden="true" />
          {geography}
        </p>
      )}
      <div className="mt-2">
        <ButtonLink href={{ pathname: '/hikes/[slug]', params: { slug } }}>{t('read')}</ButtonLink>
      </div>
    </CollageHero>
  )
}
