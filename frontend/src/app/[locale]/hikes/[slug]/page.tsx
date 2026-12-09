import type { Metadata } from 'next'
import { Suspense } from 'react'
import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { IconArrowDown } from '@tabler/icons-react'

import { HikePagination } from './components/HikePagination'
import { DynamicHikeMap } from './components/DynamicHikeMap/DynamicHikeMap'
import { MapUnavailable } from './components/DynamicHikeMap/MapUnavailable'

import { HikeGallery } from './components/HikeGallery/HikeGallery'

import { HikeNavigation, type HikeNavigationItem } from './components/HikeNavigation'
import { HikeSection } from './components/HikeSection/HikeSection'
import { HikeMasthead } from './components/HikeMasthead/HikeMasthead'
import { HikeOverview } from './components/HikeOverview/HikeOverview'
import { HikeJourney, hasHikeJourney } from './components/HikeJourney'
import { TrailFooter } from './components/TrailFooter/TrailFooter'
import { TrailFacts } from './components/TrailFacts'
import { FootstepTrail } from './components/FootstepTrail'
import { HikeArticle, hasHikeArticle } from './components/HikeArticle/HikeArticle'

import { HikeFacts } from './components/HikeFacts'

import { serverConfig } from '@/config/server'
import { ButtonLink } from '@/components/Button'
import { Container } from '@/components/Container'
import { adminApiHeaders, client, viewerFetch } from '@/api/client'
import { overnightsClient } from '@/api/tracking'
import { imageUrl } from '@/api/images'
import { InfoCards } from '@/app/[locale]/hikes/[slug]/components/InfoCards'
import { getPathname } from '@/i18n/navigation'
import { routing, type Locale } from '@/i18n/routing'
import { getHike, getPhotos, getHikeNeighbors, type Hike } from '@/api/hikes'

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

  const hike = await getHike(locale, slug)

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

  const hike = await getHike(locale, slug)

  if (!hike) {
    notFound()
  }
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
      <Suspense fallback={null}>
        <HikePageContent hike={hike} locale={locale} />
      </Suspense>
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

async function HikePageContent({ hike, locale }: { hike: Hike; locale: Locale }) {
  const [t, galleryPage, neighbors, trackingMap, overnightStays] = await Promise.all([
    getTranslations('Site'),
    getPhotos(hike.id, locale),
    getHikeNeighbors(hike.id, locale),
    getTrackingMap(hike, locale).catch(() => undefined),
    overnightsClient(serverConfig.apiBaseUrl, false, viewerFetch)(hike.id, undefined, locale).catch(
      () => [],
    ),
  ])
  const plannedMap = trackingMap?.route
  const presentation = hikePresentation(hike)
  const locationData = hike.location && locationPresentation(hike.location)
  const cards = hike.cards
  const hasJourney = hasHikeJourney(presentation.details)
  const overviewItem: HikeNavigationItem = { id: 'resources', label: t('hikeOverview') }
  const navigationItems: HikeNavigationItem[] = [
    overviewItem,
    ...(hasJourney ? [{ id: 'journey' as const, label: t('journey.title') }] : []),
    { id: 'story', label: t('about') },

    ...(galleryPage.total > 0 ? [{ id: 'photos' as const, label: t('gallery.title') }] : []),
    ...(hike.location
      ? [{ id: 'trail' as const, label: t(`locationKind.${hike.location.kind}`) }]
      : []),
  ]

  const article = {
    summary: hike.translation.summary_markdown,
    description: hike.translation.description_markdown,
  }
  const hasArticle = hasHikeArticle(article)
  const hasTrailFooter = Boolean(hike.location && locationData)
  const hasAdjacentHikes = Boolean(neighbors.previous || neighbors.next)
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
        <HikeNavigation label={t('pageContents')} items={navigationItems} />
        <HikeOverview
          map={
            plannedMap || trackingMap?.operational || hike.status === 'ongoing' ? (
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
          <div className="bg-forest-soft py-8 tablet:py-12">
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
      <div className={hasTrailFooter && !hasAdjacentHikes ? 'pb-section-block' : undefined}>
        <Container>
          <div className="@container/hike-story relative isolate pt-section-block">
            {hasArticle && <FootstepTrail />}
            <HikeSection id="story" title={t('about')} as="article" heading="prominent">
              <div className={storyWidth}>
                <HikeArticle {...article} showTranslationNotice={locale !== 'en'} />
              </div>
            </HikeSection>
          </div>
        </Container>
        {galleryPage.items.length > 0 && (
          <div className={hasArticle ? 'mt-5 tablet:mt-6' : 'mt-section-block'}>
            <HikeGallery
              draft={!hike.published}
              key={hike.id}
              hikeId={hike.id}
              hikeTitle={hike.english_title}
              locale={locale}
              initialPage={galleryPage}
            />
          </div>
        )}
        <Container>
          <HikePagination neighbors={neighbors} />
        </Container>
      </div>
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
