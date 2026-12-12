import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import { hasLocale, useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { IconArrowDown } from '@tabler/icons-react'

import styles from './HikeDetail.module.scss'
import { HikePagination } from './components/HikePagination/HikePagination'
import { DynamicHikeMap } from './components/DynamicHikeMap/DynamicHikeMap'
import { MapUnavailable } from './components/DynamicHikeMap/MapUnavailable'

import { HikeGallery } from './components/HikeGallery/HikeGallery'

import { HikeSection } from './components/HikeSection/HikeSection'
import { HikeMasthead } from './components/HikeMasthead/HikeMasthead'
import { HikeOverview } from './components/HikeOverview/HikeOverview'
import { HikeJourney, hasHikeJourney } from './components/HikeJourney/HikeJourney'
import { TrailFooter } from './components/TrailFooter/TrailFooter'
import { TrailFacts } from './components/TrailFacts/TrailFacts'
import { FootstepTrail } from './components/FootstepTrail/FootstepTrail'
import { HikeArticle, hasHikeArticle } from './components/HikeArticle/HikeArticle'

import { HikeFacts } from './components/HikeFacts/HikeFacts'
import { MapFrame } from '@/components/MapControls/MapFrame'
import {
  SectionNavigation,
  type SectionNavigationItem,
} from '@/components/SectionNavigation/SectionNavigation'

import { serverConfig } from '@/config/server'
import { ButtonLink } from '@/components/Button/Button'
import { Container } from '@/components/Container/Container'
import { adminApiHeaders, client, viewerFetch } from '@/api/client'
import { overnightsClient } from '@/api/tracking'
import { imageUrl } from '@/api/images'
import { InfoCards } from '@/app/[locale]/hikes/[slug]/components/InfoCards/InfoCards'
import { getPathname } from '@/i18n/navigation'
import { routing, type Locale } from '@/i18n/routing'
import { getHike, getHikeGallery, getHikeNeighbors, type Hike } from '@/api/hikes'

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

export default async function HikePage({
  params,
  searchParams,
}: Props & { searchParams: Promise<{ render?: string }> }) {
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

  // The browser needs scripting to insert React's streamed sections into their placeholders.
  // A scriptless visit can render those same sections in place in one complete document.
  const complete = (await searchParams).render === 'complete'
  return (
    <>
      {!complete && (
        <noscript>
          <meta httpEquiv="refresh" content="0;url=?render=complete" />
        </noscript>
      )}
      <HikeMasthead hike={hike} />
      <HikePageContent hike={hike} locale={locale} complete={complete} />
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

type DetailProps = { hike: Hike; locale: Locale }

function DetailSection({
  complete,
  fallback,
  children,
}: {
  complete: boolean
  fallback: ReactNode
  children: ReactNode
}) {
  return complete ? children : <Suspense fallback={fallback}>{children}</Suspense>
}

function HikePageContent({ hike, locale, complete }: DetailProps & { complete: boolean }) {
  const t = useTranslations('Site')
  const presentation = hikePresentation(hike)
  const cards = hike.cards
  const hasJourney = hasHikeJourney(presentation.details)
  const article = {
    summary: hike.translation.summary_markdown,
    description: hike.translation.description_markdown,
  }
  const hasArticle = hasHikeArticle(article)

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
      <section className={styles.overview} aria-label={t('hikeFacts')}>
        <DetailSection complete={complete} fallback={null}>
          <DetailNavigation hike={hike} locale={locale} hasJourney={hasJourney} />
        </DetailSection>
        <HikeOverview
          map={
            <DetailSection
              complete={complete}
              fallback={
                <section id="map" aria-label={t('map.title')}>
                  <MapFrame>{null}</MapFrame>
                </section>
              }
            >
              <HikeMapContent hike={hike} locale={locale} />
            </DetailSection>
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
          <div className={styles.journey}>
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
                      <IconArrowDown className={styles.arrow} aria-hidden="true" />
                    </ButtonLink>
                  )
                }
              />
            </Container>
          </div>
        )}
      </section>
      <Container>
        <div className={styles.story}>
          {hasArticle && <FootstepTrail />}
          <HikeSection id="story" title={t('about')} as="article" heading="prominent">
            <div className={styles.article} data-has-article={hasArticle || undefined}>
              <HikeArticle {...article} showTranslationNotice={locale !== 'en'} />
            </div>
          </HikeSection>
        </div>
      </Container>
      <DetailSection
        complete={complete}
        fallback={<div aria-hidden="true" className={styles.gallerySpace} />}
      >
        <DetailGallery hike={hike} locale={locale} hasArticle={hasArticle} />
      </DetailSection>
      <DetailSection
        complete={complete}
        fallback={<div aria-hidden="true" className={styles.pageEnd} />}
      >
        <AdjacentHikes hike={hike} locale={locale} />
      </DetailSection>
      {hike.location && (
        <LocationFooter location={hike.location} locale={locale} draft={!hike.published} />
      )}
    </>
  )
}

async function DetailNavigation({
  hike,
  locale,
  hasJourney,
}: DetailProps & { hasJourney: boolean }) {
  const [t, gallery] = await Promise.all([getTranslations('Site'), getHikeGallery(hike.id, locale)])
  const hasPhotos = Boolean(gallery?.items.length)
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

  return (
    <SectionNavigation label={t('pageContents')} items={navigationItems} chapterSection="story" />
  )
}

async function DetailGallery({ hike, locale, hasArticle }: DetailProps & { hasArticle: boolean }) {
  const gallery = await getHikeGallery(hike.id, locale)
  if (!gallery) {
    const t = await getTranslations('Site.gallery')
    return (
      <Container>
        <p role="alert">{t('loadError')}</p>
      </Container>
    )
  }
  if (gallery.items.length === 0) {
    return null
  }
  return (
    <div className={styles.gallery} data-after-article={hasArticle || undefined}>
      <HikeGallery
        draft={!hike.published}
        key={hike.id}
        hikeId={hike.id}
        hikeTitle={hike.english_title}
        locale={locale}
        initialPage={gallery}
      />
    </div>
  )
}

async function HikeMapContent({ hike, locale }: DetailProps) {
  const [t, trackingMap, overnightStays] = await Promise.all([
    getTranslations('Site'),
    getTrackingMap(hike, locale).catch(() => undefined),
    overnightsClient(serverConfig.apiBaseUrl, false, viewerFetch)(hike.id, undefined, locale).catch(
      () => [],
    ),
  ])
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

async function AdjacentHikes({ hike, locale }: DetailProps) {
  const neighbors = await getHikeNeighbors(hike.id, locale).catch(() => undefined)
  if (!neighbors || (!neighbors.previous && !neighbors.next)) {
    return (
      <div className={styles.pageEnd} data-has-location={Boolean(hike.location) || undefined} />
    )
  }
  return (
    <Container>
      <HikePagination neighbors={neighbors} />
    </Container>
  )
}

function LocationFooter({
  location,
  locale,
  draft,
}: {
  location: NonNullable<Hike['location']>
  locale: Locale
  draft: boolean
}) {
  const { ratings, details } = locationPresentation(location)
  return (
    <TrailFooter>
      <Container>
        <TrailFacts
          draft={draft}
          location={location}
          locale={locale}
          ratings={ratings}
          details={details}
        />
      </Container>
    </TrailFooter>
  )
}
