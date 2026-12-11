import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'

import { HikeOverviewMap, type MapHike } from './components/HikeOverviewMap/HikeOverviewMap'
import styles from './HikeCollection.module.css'

import { getDraftHikeCollection, getHikeCollection, getOngoingHike } from '@/api/hikes'
import { hikeCoverSources } from '@/api/images'
import { Container } from '@/components/Container/Container'
import { Heading } from '@/components/Heading/Heading'
import { HikeAnnouncement } from '@/components/HikeCard/HikeAnnouncement'
import { HikeCardGrid, HikeMapPreview } from '@/components/HikeCard/HikeCard'
import { HikeSelectionFrame } from '@/components/HikeCard/HikeSelectionFrame'
import { HikeSelectionProvider } from '@/components/HikeCard/HikeSelection'
import { SectionNavigation } from '@/components/SectionNavigation'
import { StructuredData } from '@/components/StructuredData'
import {
  collectionDates,
  draftHikesSectionId,
  groupHikesByDeparture,
  orderMapChooser,
  sortHikeCollection,
  type HikeYearGroup,
} from '@/hiking/collection'
import { routing } from '@/i18n/routing'
import { publicConfig } from '@/config/public'
import { pageMetadata } from '@/seo/metadata'
import { collectionData } from '@/seo/structuredData'
import { hikesLanguages, hikesPath } from '@/seo/urls'

type Props = { params: Promise<{ locale: string }> }
const collectionRow =
  'grid gap-3 desktop:grid-cols-[var(--spacing-hike-year-column)_minmax(0,1fr)] desktop:[&>:last-child]:col-start-2'
const collectionHeading = 'mb-heading-copy'

function yearRows(groups: HikeYearGroup[], prefix: string, unknownYear: string) {
  return groups.map(([year, hikes]) => ({
    id: `${prefix}-${year == null ? 'undated' : String(year)}`,
    label: year == null ? unknownYear : String(year),
    hikes,
  }))
}

function YearRows({ rows }: { rows: ReturnType<typeof yearRows> }) {
  return (
    <div className={`grid tablet:gap-section-content ${styles.years}`}>
      {rows.map(({ id, label, hikes }) => (
        <section key={id} id={id} className={collectionRow} aria-labelledby={`${id}-heading`}>
          <div className="desktop:pt-hike-selection-top desktop:[&>h3]:trim-heading-start">
            <Heading as="h3" id={`${id}-heading`} variant="subsection" tone="brand">
              {label}
            </Heading>
          </div>
          <HikeCardGrid hikes={hikes} id={id} />
        </section>
      ))}
    </div>
  )
}

export async function generateMetadata({ params }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    return {}
  }
  const t = await getTranslations({ locale, namespace: 'Site' })
  return pageMetadata({
    locale,
    title: t('hikes'),
    description: t('hikeCollection.introduction'),
    path: hikesPath(locale),
    languages: hikesLanguages(),
    imageAlt: t('sharingImageAlt'),
  })
}

export default async function Hikes({ params }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }
  const [published, drafts, activity, t] = await Promise.all([
    getHikeCollection(locale),
    getDraftHikeCollection(locale),
    getOngoingHike(locale),
    getTranslations({ locale, namespace: 'Site' }),
  ])
  const ongoing = activity?.announcement ? activity : undefined
  const { plannedGroups, groups } = sortHikeCollection(published)
  const upcoming = yearRows(plannedGroups, 'planned-hikes', t('hikeCollection.unknownYear'))
  const archive = yearRows(groups, 'hikes', t('hikeCollection.unknownYear'))
  const draftYears = yearRows(
    groupHikesByDeparture(drafts, (hike) => hike.start_at ?? hike.end_at),
    draftHikesSectionId,
    t('hikeCollection.unknownYear'),
  )
  const navigation = [
    { id: 'overview-map', label: t('hikeCollection.overviewMap') },
    ...(draftYears.length > 0
      ? [
          {
            id: draftHikesSectionId,
            label: t('hikeCollection.drafts'),
            children: draftYears.map(({ id, label }) => ({ id, label })),
          },
        ]
      : []),
    ...(ongoing ? [{ id: 'ongoing-hike', label: t('hikeCollection.ongoingSection') }] : []),
    ...(upcoming.length > 0
      ? [
          {
            id: 'planned-hikes',
            label: t('hikeCollection.planned'),
            children: upcoming.map(({ id, label }) => ({ id, label })),
          },
        ]
      : []),
    ...(archive.length > 0
      ? [
          {
            id: 'past-hikes',
            label: t('hikeCollection.past'),
            children: archive.map(({ id, label }) => ({ id, label })),
          },
        ]
      : []),
  ]
  const firstCollection = navigation[1]?.id ?? 'hike-collection'
  const chooserOrder = new Map(orderMapChooser(published).map(({ id }, index) => [id, index]))
  const overview: MapHike[] = published.flatMap((hike) => {
    if (!hike.published || !hike.start || hike.start.length !== 2) {
      return []
    }
    const title = hike.title || t('untitledHike')
    const cover = hikeCoverSources(hike)
    return [
      {
        id: hike.id,
        title,
        label: hike.start_name || hike.location_name || hike.geographic_label || title,
        photo: cover?.thumbnail ?? cover?.card,
        year: collectionDates(hike).year,
        start: [hike.start[0], hike.start[1]],
        category: hike.category,
        chooserOrder: chooserOrder.get(hike.id) ?? published.length,
        preview: <HikeMapPreview hike={hike} />,
      },
    ]
  })

  return (
    <HikeSelectionProvider>
      {overview.length > 0 && (
        <link
          rel="preload"
          as="fetch"
          href={publicConfig.collectionMapUrl}
          crossOrigin="anonymous"
        />
      )}
      <StructuredData data={collectionData(locale, published, t('hikes'))} />
      <HikeOverviewMap
        hikes={overview}
        browseTarget={firstCollection}
        introduction={
          <>
            <Heading as="h1" variant="section" tone="inverse">
              {t('hikes')}
            </Heading>
            <p className="text-base">{t('hikeCollection.introduction')}</p>
          </>
        }
      />
      <SectionNavigation label={t('pageContents')} items={navigation} />
      <div id="hike-collection" className={`section-anchor-flush ${styles.collection}`}>
        {draftYears.length > 0 && (
          <section
            id={draftHikesSectionId}
            className="section-anchor-flush"
            aria-labelledby="draft-hikes-heading"
          >
            <Container>
              <div className={collectionHeading}>
                <Heading
                  as="h2"
                  id="draft-hikes-heading"
                  eyebrow={t('hikeCollection.eyebrows.drafts')}
                >
                  {t('hikeCollection.drafts')}
                </Heading>
              </div>
              <YearRows rows={draftYears} />
            </Container>
          </section>
        )}
        {ongoing?.announcement && (
          <section
            id="ongoing-hike"
            className={`section-anchor-flush ${styles.ongoing}`}
            aria-label={t('hikeCollection.ongoingSection')}
          >
            <Container>
              <HikeSelectionFrame id={ongoing.id}>
                <HikeAnnouncement
                  slug={ongoing.slug}
                  announcement={ongoing.announcement}
                  tone="light"
                />
              </HikeSelectionFrame>
            </Container>
          </section>
        )}
        {upcoming.length > 0 && (
          <section
            id="planned-hikes"
            className="section-anchor-flush"
            aria-labelledby="planned-hikes-heading"
          >
            <Container>
              <div className={collectionHeading}>
                <Heading
                  as="h2"
                  id="planned-hikes-heading"
                  eyebrow={t('hikeCollection.eyebrows.planned')}
                >
                  {t('hikeCollection.planned')}
                </Heading>
              </div>
              <YearRows rows={upcoming} />
            </Container>
          </section>
        )}
        {archive.length > 0 && (
          <section
            id="past-hikes"
            className={`section-anchor-flush bg-hike-archive ${styles.archive}`}
            aria-labelledby="past-hikes-heading"
          >
            <Container>
              <div className={collectionHeading}>
                <Heading
                  as="h2"
                  id="past-hikes-heading"
                  eyebrow={t('hikeCollection.eyebrows.past')}
                >
                  {t('hikeCollection.past')}
                </Heading>
              </div>
              <YearRows rows={archive} />
            </Container>
          </section>
        )}
        {navigation.length === 1 && (
          <Container>
            <p className={styles.empty}>{t('empty')}</p>
          </Container>
        )}
      </div>
    </HikeSelectionProvider>
  )
}
