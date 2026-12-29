import { getTranslations } from 'next-intl/server'
import { hasLocale } from 'next-intl'
import { notFound } from 'next/navigation'
import { Discovery } from './Discovery'
import { OverviewAuthor } from './Author'
import styles from './Locations.module.scss'
import { routing } from '@/i18n/routing'
import { publicConfig } from '@/config/public'
import { hasSession } from '@/admin/security'
import { getLocationCards, draftLocations } from '@/api/locations'
import { Heading } from '@/components/Heading/Heading'
import { Container } from '@/components/Container/Container'
import { HikeSelectionProvider } from '@/components/HikeCard/HikeSelection'
import grid from '@/components/HikeCard/HikeCard.module.scss'
import { LocationCard } from '@/components/LocationCard/LocationCard'
import { cardData } from '@/locations/cardData'
import { pageMetadata } from '@/seo/metadata'
import { locationsPath, locationsLanguages, locationPath, absoluteUrl } from '@/seo/urls'
import { StructuredData } from '@/components/StructuredData'

type Props = { params: Promise<{ locale: string }> }

export async function generateMetadata({ params }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    return {}
  }
  const t = await getTranslations({ locale, namespace: 'Site' })

  const metadata = pageMetadata({
    locale,
    title: t('locations.heading'),
    path: locationsPath(locale),
    languages: locationsLanguages(),
    description: t('locations.metaDescription'),
    imageAlt: t('sharingImageAlt'),
  })

  return (await hasSession()) ? { ...metadata, robots: { index: false, follow: false } } : metadata
}

export default async function Locations({ params }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }
  const [published, drafts, t] = await Promise.all([
    getLocationCards(locale),
    draftLocations(locale),
    getTranslations({ locale, namespace: 'Site' }),
  ])
  const items = published
    .map((item) => ({ ...cardData(item), area_m2: item.area_m2 }))
    .sort(
      (a, b) =>
        a.location.name.localeCompare(b.location.name, locale) ||
        a.location.id.localeCompare(b.location.id),
    )

  return (
    <HikeSelectionProvider>
      {items.length > 0 && (
        <link
          rel="preload"
          as="fetch"
          href={publicConfig.collectionMapUrl}
          crossOrigin="anonymous"
        />
      )}
      <StructuredData
        data={{
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          inLanguage: locale,
          url: absoluteUrl(locationsPath(locale)),
          name: t('locations.heading'),
          mainEntity: {
            '@type': 'ItemList',
            itemListElement: items.map(({ location }, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: location.name,
              url: absoluteUrl(locationPath(locale, location)),
            })),
          },
        }}
      />
      <Discovery items={items}>
        <OverviewAuthor />
        {drafts.length > 0 && (
          <section
            id="draft-locations"
            tabIndex={-1}
            aria-labelledby="draft-locations-heading"
            className={`section-anchor-flush ${styles.drafts}`}
          >
            <Container>
              <Heading
                as="h2"
                id="draft-locations-heading"
                eyebrow={t('hikeCollection.eyebrows.drafts')}
              >
                {t('locations.drafts')}
              </Heading>
              <div className={grid.grid}>
                {drafts.map((item) => (
                  <LocationCard key={item.location.id} item={cardData(item)} />
                ))}
              </div>
            </Container>
          </section>
        )}
      </Discovery>
    </HikeSelectionProvider>
  )
}
