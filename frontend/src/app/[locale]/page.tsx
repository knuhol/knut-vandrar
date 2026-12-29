import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'

import styles from './Home.module.scss'
import { SeasonalLocations } from './components/SeasonalLocations'
import { FeaturedFilm } from './components/FeaturedFilm/FeaturedFilm'
import { HomeContent } from './components/HomeContent/HomeContent'
import { Hero } from './components/Hero/Hero'
import { shuffleHeroPhotos } from './components/Hero/homeHeroPhotos'
import { LanguageNotice } from './components/LanguageNotice/LanguageNotice'

import { LANGUAGE_NOTICE_PARAMETER, MISSING_HIKE_TRANSLATION } from '@/i18n/languageNotice'
import { routing } from '@/i18n/routing'
import { getHikeCollection, getOngoingHike } from '@/api/hikes'
import { sortHikeCollection } from '@/hiking/collection'
import { HikeCardGrid } from '@/components/HikeCard/HikeCard'
import { HikeCardBrowse } from '@/components/HikeCard/HikeCardBrowse'
import { HikeAnnouncement } from '@/components/HikeCard/HikeAnnouncement'
import { Container } from '@/components/Container/Container'
import { ButtonLink } from '@/components/Button/Button'
import { CollagePromotion } from '@/components/CollageHero/CollagePromotion'
import { Heading } from '@/components/Heading/Heading'
import { featuredFilm } from '@/config/featuredFilm'
import { youtubeId } from '@/media/youtube'
import { pageMetadata } from '@/seo/metadata'
import { homeLanguages, homePath, hikesPath, absoluteUrl } from '@/seo/urls'

type Query = {
  offset?: string | string[]
  multiDayOffset?: string | string[]
  [LANGUAGE_NOTICE_PARAMETER]?: string | string[]
}
type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Query> }

export async function generateMetadata({ params }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    return {}
  }

  const t = await getTranslations({ locale, namespace: 'Site' })

  return pageMetadata({
    locale,
    title: t('homeMetadataTitle'),
    description: t('metadataDescription'),
    path: homePath(locale),
    languages: { ...homeLanguages(), 'x-default': absoluteUrl('/') },
    imageAlt: t('sharingImageAlt'),
  })
}

export default async function Home({ params, searchParams }: Props) {
  const { locale } = await params
  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }

  const query = await searchParams
  if (query.offset !== undefined || query.multiDayOffset !== undefined) {
    permanentRedirect(hikesPath(locale))
  }

  const [published, ongoing, t] = await Promise.all([
    getHikeCollection(locale),
    getOngoingHike(locale),
    getTranslations({ locale, namespace: 'Site.hikeCollection' }),
  ])
  const { upcoming, selected } = sortHikeCollection(published)
  const videoId = featuredFilm ? youtubeId(featuredFilm.url) : undefined

  return (
    <>
      {query[LANGUAGE_NOTICE_PARAMETER] === MISSING_HIKE_TRANSLATION && <LanguageNotice />}
      <Hero initialPhotoOrder={shuffleHeroPhotos()} />
      <div className={styles.body}>
        <Container gutter="wide">
          <HomeContent
            featured={
              ongoing?.announcement ? (
                <HikeAnnouncement slug={ongoing.slug} announcement={ongoing.announcement} />
              ) : featuredFilm && videoId ? (
                <FeaturedFilm
                  videoId={videoId}
                  thumbnail={featuredFilm.thumbnail}
                  trailer={featuredFilm.trailers[locale]}
                />
              ) : null
            }
            recommendations={<SeasonalLocations locale={locale} />}
            promotion={
              <CollagePromotion
                id="explore-all-hikes"
                tone="light"
                title={t('explore')}
                description={t('exploreDescription')}
                action={<ButtonLink href="/hikes">{t('explore')}</ButtonLink>}
              />
            }
          >
            {(
              [
                { id: 'upcoming', hikes: upcoming },
                { id: 'selected', hikes: selected },
              ] as const
            ).map(
              ({ id, hikes }) =>
                hikes.length > 0 && (
                  <section key={id} aria-labelledby={`${id}-heading`}>
                    <div className={styles.sectionHeading}>
                      <Heading as="h2" id={`${id}-heading`} eyebrow={t(`eyebrows.${id}`)}>
                        {t(id)}
                      </Heading>
                    </div>
                    <HikeCardBrowse label={t(id)}>
                      <HikeCardGrid hikes={hikes} id={id} />
                    </HikeCardBrowse>
                  </section>
                ),
            )}
          </HomeContent>
        </Container>
      </div>
    </>
  )
}
