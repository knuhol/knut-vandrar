import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { IconArrowUpRight } from '@tabler/icons-react'
import { Experience, Introduction } from '../Author'
import { DestinationMap } from '../LocationMap'
import { HikeGallery } from '../../hikes/[slug]/components/HikeGallery/HikeGallery'
import { HikePagination } from '../../hikes/[slug]/components/HikePagination/HikePagination'
import { LocationLogo } from '../../hikes/[slug]/components/TrailFacts/TrailFacts'
import { TrailTags } from '../../hikes/[slug]/components/TrailTags/TrailTags'
import masthead from '../../hikes/[slug]/components/HikeMasthead/HikeMasthead.module.scss'
import styles from './Destination.module.scss'
import { Practical } from './Practical'
import {
  getDestination,
  locationDirectory,
  locationGallery,
  locationTranslations,
} from '@/api/locations'
import { getHikeCollection } from '@/api/hikes'
import { czechMonths } from '@/i18n/locationMessages'
import { routing } from '@/i18n/routing'
import { Link } from '@/i18n/navigation'
import { locationId, locationSlug, type NamedLocation } from '@/locations/routes'
import { cardData } from '@/locations/cardData'
import { locationCover } from '@/locations/presentation'
import { Heading } from '@/components/Heading/Heading'
import { Container } from '@/components/Container/Container'
import {
  LocationPhoto,
  LocationSymbol,
  WaymarkingBadge,
} from '@/components/LocationCard/LocationCard'
import { ExternalButtonLink } from '@/components/Button/Button'
import { HikeCardGrid } from '@/components/HikeCard/HikeCard'
import { Markdown } from '@/components/Markdown/Markdown'
import { PublicHikeStatus } from '@/components/PublicHikeStatus/PublicHikeStatus'
import { StructuredData } from '@/components/StructuredData'
import { pageMetadata } from '@/seo/metadata'
import { metadataDescription } from '@/seo/text'
import { locationLanguages, locationPath, absoluteUrl } from '@/seo/urls'

// The badge already presents these assigned KV-90 tags. Keep all other editorial tags.
const waymarkingTags = new Set([
  '716d6426-9aa3-5b60-a948-b8d7236cace1',
  '3c9d9c33-fd2a-5591-a0ef-fc9a70067c95',
  '276c1edb-dd31-5fe6-b41e-fcfb77b23316',
])

function completionMonth(locale: string, date: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat(locale, {
    month: locale === 'cs' ? 'numeric' : 'long',
    year: 'numeric',
    timeZone,
  })
  if (locale !== 'cs') {
    return format.format(date)
  }
  const parts = format.formatToParts(date)
  const month = Number(parts.find((part) => part.type === 'month')?.value)

  return czechMonths[month - 1] + ' ' + (parts.find((part) => part.type === 'year')?.value ?? '')
}

type Props = { params: Promise<{ locale: string; slug: string }> }
async function resolveLocation({ params }: Props) {
  const { locale, slug } = await params
  const id = locationId(slug)
  if (!hasLocale(routing.locales, locale) || !id) {
    notFound()
  }
  const item = await getDestination(locale, id)
  if (!item) {
    notFound()
  }
  if (slug !== locationSlug(item.location)) {
    permanentRedirect(locationPath(locale, item.location))
  }

  return { locale, slug, item }
}

export async function generateMetadata(props: Props) {
  const { locale, item } = await resolveLocation(props)
  const { location } = item
  if (!location.published) {
    return { robots: { index: false, follow: false } }
  }
  const t = await getTranslations({ locale, namespace: 'Site' })
  const languages = locationLanguages(await locationTranslations(locale, location))

  return pageMetadata({
    locale,
    title: `${location.name} · ${t(`locationKind.${location.kind}`)}`,
    description: metadataDescription(
      location.description_markdown ?? '',
      t('locations.description', { name: location.name }),
    ),
    path: locationPath(locale, location),
    languages,
    image: locationCover(cardData(item), 'desktop'),
    imageAlt: location.name,
  })
}
function neighbor(entry?: NamedLocation) {
  return entry ? { title: entry.name, slug: locationSlug(entry) } : undefined
}

export default async function LocationPage(props: Props) {
  const { locale, item, slug } = await resolveLocation(props)
  const { location } = item
  const draft = !location.published
  const associations = item.hikes ?? []
  const [t, directory, collection, gallery] = await Promise.all([
    getTranslations({ locale, namespace: 'Site' }),
    draft ? [] : locationDirectory(locale),
    associations.length > 0 ? getHikeCollection(locale) : [],
    locationGallery(item, locale).catch(() => undefined),
  ])
  const index = directory.findIndex((entry) => entry.id === location.id)
  const regions = new Intl.DisplayNames(locale, { type: 'region' })
  const countries = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    location.country_codes
      .map((code) => regions.of(code) ?? code)
      .sort((a, b) => a.localeCompare(b, locale)),
  )
  const associated = new Map(collection.map((hike) => [hike.id, hike]))
  const hikes = associations.flatMap(({ id }) => associated.get(id) ?? [])
  const completed = associations.filter((hike) => hike.status === 'completed')
  const latest = completed
    .filter((hike) => hike.actual_end_at)
    .sort((a, b) => Date.parse(b.actual_end_at ?? '') - Date.parse(a.actual_end_at ?? ''))
    .at(0)
  const date = latest?.actual_end_at
    ? completionMonth(
        locale,
        new Date(latest.actual_end_at),
        latest.time_zone ?? 'Europe/Stockholm',
      )
    : 'none'
  const name = location.name || t('locations.untitled')
  const eyebrow = [t(`locationKind.${location.kind}`), countries].filter(Boolean).join(' · ')
  const tags = location.tags?.filter((tag) => !item.waymarking || !waymarkingTags.has(tag.id))
  const about = location.description_markdown || location.logo_url || location.official_url
  const card = cardData(item)

  return (
    <>
      {!draft && (
        <StructuredData
          data={{
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: location.name,
            url: absoluteUrl(locationPath(locale, location)),
            inLanguage: locale,
            about: { '@type': 'Place', name: location.name },
          }}
        />
      )}
      <header
        className={`${masthead.landscape} ${styles.hero}`}
        data-header-backdrop=""
        data-terrain={item.terrain}
      >
        <LocationPhoto hero item={card} />
        <div className={`${masthead.breadcrumbBar} ${styles.crumbs}`}>
          <Container>
            <nav aria-label={t('breadcrumbs')} className={masthead.breadcrumb}>
              <ol className={masthead.breadcrumbItems}>
                <li>
                  <Link href="/locations" className={masthead.breadcrumbLink}>
                    {t('locations.title')}
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page">{name}</li>
              </ol>
            </nav>
          </Container>
        </div>
        <Container>
          <div className={`${masthead.content} ${styles.identity} content-enter`}>
            {draft && <PublicHikeStatus status="draft" appearance="inverted" />}
            <WaymarkingBadge kind={location.kind} value={item.waymarking} />
            <Heading
              tone="inverse"
              eyebrow={
                location.kind === 'area' ? (
                  <span className={styles.areaLabel}>
                    <LocationSymbol trail={false} />
                    {eyebrow}
                  </span>
                ) : (
                  eyebrow
                )
              }
            >
              {name}
            </Heading>
            {tags?.length ? (
              <div className={styles.tags}>
                <TrailTags tags={tags} hero />
              </div>
            ) : null}
          </div>
        </Container>
      </header>
      {(about || completed.length > 0) && (
        <Container>
          <div className={styles.about}>
            {about && (
              <div
                className={styles.description}
                data-prose={Boolean(location.description_markdown) || undefined}
              >
                {location.description_markdown && (
                  <>
                    <Heading as="h2" variant="minor">
                      {t('locations.about', { name })}
                    </Heading>
                    <Markdown>{location.description_markdown}</Markdown>
                  </>
                )}
                {location.logo_url && (
                  <div className={styles.logo}>
                    <LocationLogo location={location} draft={draft} />
                  </div>
                )}
                {location.official_url && (
                  <div className={styles.official}>
                    <ExternalButtonLink
                      href={location.official_url}
                      aria-label={t('locations.officialName', { name })}
                      target="_blank"
                      rel="noopener noreferrer"
                      size="small"
                    >
                      {t('locations.website')}
                      <IconArrowUpRight size={18} aria-hidden="true" />
                    </ExternalButtonLink>
                  </div>
                )}
              </div>
            )}
            {completed.length > 0 && (
              <Experience
                statement={t('locations.experience', { count: completed.length, date })}
                slug={slug}
                associated={hikes.length > 0}
              />
            )}
          </div>
        </Container>
      )}
      <section className={styles.plan}>
        <Container>
          <Heading as="h2" eyebrow={t('locations.plan')}>
            {t('locations.know')}
          </Heading>
          <Practical item={item} />
          {item.geometry?.type && (
            <section className={styles.map}>
              <Heading as="h3" variant="minor">
                {t('locations.where')}
              </Heading>
              <div>
                <DestinationMap
                  item={{ ...card, geometry: item.geometry, area_m2: item.area_m2 }}
                />
              </div>
            </section>
          )}
        </Container>
      </section>
      {gallery?.items.length ? (
        <section
          className={styles.gallery}
          id="photos"
          aria-label={t('locations.photos', { name })}
        >
          <Container>
            <Heading id="photos-title" as="h2" eyebrow={t('locations.inspire')}>
              {t('locations.gallery')}
            </Heading>
          </Container>
          <HikeGallery
            location
            draft={draft}
            hikeId={location.id}
            hikeTitle={name}
            locale={locale}
            initialPage={{
              total: gallery.total,
              items: gallery.items.map(
                ({
                  id,
                  width,
                  height,
                  featured,
                  thumbnail_url,
                  image_url,
                  sources,
                  alt,
                  caption,
                }) => ({
                  id,
                  width,
                  height,
                  featured,
                  thumbnail_url,
                  image_url,
                  sources,
                  alt: alt || t('locations.photo', { name }),
                  caption,
                }),
              ),
            }}
          />
        </section>
      ) : null}
      {index >= 0 && (
        <Container>
          <HikePagination
            locations
            neighbors={{
              previous: neighbor(directory[index - 1]),
              next: neighbor(directory[index + 1]),
            }}
          />
        </Container>
      )}
      {hikes.length > 0 && (
        <section
          className={styles.associated}
          id="associated-hikes"
          tabIndex={-1}
          aria-labelledby="associated-hikes-heading"
        >
          <Container>
            <Heading as="h2" id="associated-hikes-heading">
              {t('locations.associated')}
            </Heading>
            <Introduction />
            <HikeCardGrid hikes={hikes} id="associated-hikes" />
          </Container>
        </section>
      )}
    </>
  )
}
