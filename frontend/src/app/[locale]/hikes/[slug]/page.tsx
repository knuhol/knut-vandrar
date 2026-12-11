import type { Metadata } from 'next'
import { Suspense } from 'react'
import { hasLocale, useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { IconArrowDown } from '@tabler/icons-react'

import { HikePagination } from './components/HikePagination'
import { DynamicHikeMap } from './components/DynamicHikeMap/DynamicHikeMap'
import { MapUnavailable } from './components/DynamicHikeMap/MapUnavailable'

import { HikeGallery } from './components/HikeGallery/HikeGallery'

import { HikeSection } from './components/HikeSection/HikeSection'
import { HikeMasthead } from './components/HikeMasthead/HikeMasthead'
import { HikeOverview } from './components/HikeOverview/HikeOverview'
import { HikeJourney, hasHikeJourney } from './components/HikeJourney'
import { TrailFooter } from './components/TrailFooter/TrailFooter'
import { TrailFacts } from './components/TrailFacts'
import { FootstepTrail } from './components/FootstepTrail'
import { HikeArticle, hasHikeArticle } from './components/HikeArticle/HikeArticle'

import { HikeFacts } from './components/HikeFacts'
import { MapFrame } from '@/components/MapControls/MapFrame'
import { MapLoading } from '@/components/MapControls/MapLoading/MapLoading'
import { SectionNavigation, type SectionNavigationItem } from '@/components/SectionNavigation'

import { serverConfig } from '@/config/server'
import { ButtonLink } from '@/components/Button/Button'
import { Container } from '@/components/Container/Container'
import { adminApiHeaders, client, viewerFetch } from '@/api/client'
import { overnightsClient } from '@/api/tracking'
import { imageUrl } from '@/api/images'
import { InfoCards } from '@/app/[locale]/hikes/[slug]/components/InfoCards'
import { getPathname } from '@/i18n/navigation'
import { routing, type Locale } from '@/i18n/routing'
import {
  getHike,
  getHikePage,
  type Hike,
  type HikeGalleryPage,
  type HikeNeighbors,
} from '@/api/hikes'

import { hikePresentation, locationPresentation } from '@/hiking/presentation'
import { pageMetadata } from '@/seo/metadata'
import { metadataDescription } from '@/seo/text'
import { hikeLanguages, hikePath, hikeSharingImage } from '@/seo/urls'
import { siteIdentity } from '@/config/site'
import { hikeData } from '@/seo/structuredData'
import { StructuredData } from '@/components/StructuredData'

type Props = { params: Promise<{ locale: string; slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params

  if (!hasLocale(routing.locales, locale)) {
    return {}
  }

  const hike = await getHike(locale, slug, true)

  if (!hike) {
    notFound()
  }
  const t = await getTranslations({ locale, namespace: 'Site' })

  return pageMetadata({
    locale,
    title: hike.translation.title,
    description: metadataDescription(
      hike.translation.summary_markdown,
      t('metadataDescription'),
      hike.translation.geographic_label,
    ),
    path: hikePath(locale, hike.translation.slug),
    languages: hikeLanguages(hike.available_translations),
    image: hike.cover_image_url ? hikeSharingImage(locale, hike.translation.slug) : undefined,
    imageSize: siteIdentity.sharingImage,
    imageAlt: hike.cover_image_url ? hike.translation.title : t('sharingImageAlt'),
    article: true,
  })
}

export default async function HikePage({ params }: Props) {
  const { locale, slug } = await params

  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }

  const page = await getHikePage(locale, slug)

  if (!page) {
    notFound()
  }
  const { hike, gallery, neighbors } = page
  if (slug !== hike.translation.slug) {
    permanentRedirect(
      getPathname({
        locale,
        href: {
          pathname: '/hikes/[slug]',
          params: { slug: hike.translation.slug },
        },
      }),
    )
  }

  return (
    <>
      <HikeMasthead hike={hike} />
      <HikePageContent hike={hike} locale={locale} gallery={gallery} neighbors={neighbors} />
    </>
  )
}

async function getTrackingMap(hike: Hike, locale: Locale) {
  const params = { hike_id: hike.id }
  const headers =
    serverConfig.deploymentEnvironment === 'local' ? await adminApiHeaders() : undefined
  if (headers && hike.status === 'ongoing') {
    const status = await client['/api/hikes/{hike_id}/operational-replay'].get({
      headers,
      params,
      query: { locale },
    })
    if (status.ok) {
      const map = await client['/api/hikes/{hike_id}/planned-map'].get({
        params,
        query: { locale },
      })
      return {
        route: map.status === 200 ? await map.json() : undefined,
        operational: await status.json(),
        trackingUnavailable: map.status === 204,
      }
    }
  }
  if (headers) {
    const response = await client['/api/hikes/{hike_id}/tracking-replay'].get({
      headers,
      params,
      query: { locale },
    })
    if (response.ok) {
      const replay = await response.json()
      if (replay.route) {
        return { route: replay.route, replay }
      }
    }
  }
  const response = await client['/api/hikes/{hike_id}/planned-map'].get({
    params,
    query: { locale },
  })
  if (response.status === 204) {
    return { trackingUnavailable: true }
  }
  return response.status === 200 ? { route: await response.json() } : undefined
}

function HikePageContent({
  hike,
  locale,
  gallery,
  neighbors,
}: {
  hike: Hike
  locale: Locale
  gallery: HikeGalleryPage
  neighbors: HikeNeighbors
}) {
  const t = useTranslations('Site')
  const trackingMap = getTrackingMap(hike, locale).catch(() => undefined)
  const overnightStays = overnightsClient(serverConfig.apiBaseUrl, false, viewerFetch)(
    hike.id,
    undefined,
    locale,
  ).catch(() => [])
  const presentation = hikePresentation(hike)
  const cards = hike.cards
  const hasJourney = hasHikeJourney(presentation.details)
  const hasPhotos = gallery.items.length > 0
  const overviewItem: SectionNavigationItem = { id: 'resources', label: t('hikeOverview') }
  const navigationItems: SectionNavigationItem[] = [
    overviewItem,
    ...(hasJourney ? [{ id: 'journey' as const, label: t('journey.title') }] : []),
    { id: 'story', label: t('about') },
    ...(hasPhotos ? [{ id: 'photos', label: t('gallery.title') }] : []),

    ...(hike.location
      ? [{ id: 'trail' as const, label: t(`locationKind.${hike.location.kind}`) }]
      : []),
  ]

  const article = {
    summary: hike.translation.summary_markdown,
    description: hike.translation.description_markdown,
  }
  const hasArticle = hasHikeArticle(article)
  const storyWidth = hasArticle
    ? '@footstep-story/hike-story:pr-(--spacing-footstep-gutter) @max-footstep-story/hike-story:[--article-max-inline-size:none]'
    : '[--article-max-inline-size:none]'

  return (
    <>
      <StructuredData
        data={hikeData(
          locale,
          hike,
          t('hikes'),
          hike.cover_image_url ? imageUrl(hike.cover_image_url) : undefined,
        )}
      />
      <section className="relative bg-cream" aria-label={t('hikeFacts')}>
        <SectionNavigation
          label={t('pageContents')}
          items={navigationItems}
          chapterSection="story"
        />
        <HikeOverview
          map={
            <Suspense
              fallback={
                <section id="map" aria-label={t('map.title')}>
                  <MapFrame>
                    <MapLoading ready={false} />
                  </MapFrame>
                </section>
              }
            >
              <HikeMapContent
                hike={hike}
                locale={locale}
                trackingMap={trackingMap}
                overnightStays={overnightStays}
              />
            </Suspense>
          }
        >
          <HikeFacts hike={hike} endpoints={presentation.endpoints} />
          {cards.length > 0 && (
            <section aria-label={t('hikeResources')}>
              <InfoCards
                cards={cards}
                hikeId={hike.id}
                hikeTitle={hike.english_title}
                locale={locale}
              />
            </section>
          )}
        </HikeOverview>
        {hasJourney && (
          <div className="bg-forest-soft py-public-section-mobile tablet:py-12">
            <Container>
              <HikeJourney
                details={presentation.details}
                status={hike.status}
                more={
                  hike.location && (
                    <ButtonLink
                      size="small"
                      variant="secondary"
                      href={{
                        pathname: '/hikes/[slug]',
                        params: { slug: hike.translation.slug },
                        hash: 'trail',
                      }}
                    >
                      {t(hike.location.kind === 'trail' ? 'moreAboutTrail' : 'moreAboutArea')}
                      <IconArrowDown className="size-4" aria-hidden="true" />
                    </ButtonLink>
                  )
                }
              />
            </Container>
          </div>
        )}
      </section>
      <Container>
        <div className="@container/hike-story relative isolate pt-public-section-mobile tablet:pt-section-block">
          {hasArticle && <FootstepTrail />}
          <HikeSection id="story" title={t('about')} as="article" heading="prominent">
            <div className={storyWidth}>
              <HikeArticle {...article} showTranslationNotice={locale !== 'en'} />
            </div>
          </HikeSection>
        </div>
      </Container>
      {hasPhotos && (
        <div
          className={
            hasArticle
              ? 'mt-public-section-mobile tablet:mt-6'
              : 'mt-public-section-mobile tablet:mt-section-block'
          }
        >
          <HikeGallery
            draft={!hike.published}
            key={hike.id}
            hikeId={hike.id}
            hikeTitle={hike.english_title}
            locale={locale}
            initialPage={gallery}
          />
        </div>
      )}
      <HikePageEnd hike={hike} locale={locale} neighbors={neighbors} />
    </>
  )
}

async function HikeMapContent({
  hike,
  locale,
  trackingMap: map,
  overnightStays: stays,
}: {
  hike: Hike
  locale: Locale
  trackingMap: ReturnType<typeof getTrackingMap>
  overnightStays: ReturnType<ReturnType<typeof overnightsClient>>
}) {
  const [t, trackingMap, overnightStays] = await Promise.all([getTranslations('Site'), map, stays])
  const plannedMap = trackingMap?.route
  return plannedMap || trackingMap?.operational || hike.status === 'ongoing' ? (
    <DynamicHikeMap
      draft={!hike.published}
      key={hike.id}
      hikeId={hike.id}
      hikeSlug={hike.translation.slug}
      locale={locale}
      route={plannedMap}
      overnightStays={overnightStays}
      timeZone={hike.time_zone ?? 'Europe/Stockholm'}
      startsAt={hike.actual_start_at ?? undefined}
      ongoing={hike.status === 'ongoing'}
      replay={trackingMap?.replay}
      operational={trackingMap?.operational}
      completed={hike.status === 'completed'}
      aborted={hike.status === 'aborted'}
      areaName={hike.location?.kind === 'area' ? hike.location.name : undefined}
      trackingUnavailable={trackingMap?.trackingUnavailable}
    />
  ) : (
    <section id="map" aria-label={t('map.title')}>
      <MapUnavailable />
    </section>
  )
}

function HikePageEnd({
  hike,
  locale,
  neighbors,
}: {
  hike: Hike
  locale: Locale
  neighbors: HikeNeighbors
}) {
  const locationData = hike.location && locationPresentation(hike.location)
  const hasAdjacentHikes = Boolean(neighbors.previous || neighbors.next)
  return (
    <>
      {hasAdjacentHikes ? (
        <Container>
          <HikePagination neighbors={neighbors} />
        </Container>
      ) : (
        <div
          className={
            locationData
              ? 'pb-public-section-mobile tablet:pb-section-block'
              : 'pb-public-section-mobile tablet:hidden'
          }
        />
      )}
      {hike.location && locationData && (
        <TrailFooter>
          <Container>
            <TrailFacts
              draft={!hike.published}
              location={hike.location}
              locale={locale}
              ratings={locationData.ratings}
              details={locationData.details}
            />
          </Container>
        </TrailFooter>
      )}
    </>
  )
}
