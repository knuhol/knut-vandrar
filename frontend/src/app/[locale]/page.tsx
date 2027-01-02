import { hasLocale } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { notFound, permanentRedirect } from 'next/navigation'
import { homeEditorial } from './components/HomeContent/content'
import { HomeContent } from './components/HomeContent/HomeContent'
import { HomeEntrance } from './components/HomeEntrance'

import styles from './Home.module.scss'
import { Highlights } from './components/Hero/Highlights'
import { ongoingFacts } from './components/Hero/ongoing'
import { publicRows, selectHighlights } from './homeContent'
import { Hero } from './components/Hero/Hero'
import { shuffleHeroPhotos } from './components/Hero/homeHeroPhotos'
import { LanguageNotice } from './components/LanguageNotice/LanguageNotice'
import { cardData } from '@/locations/cardData'
import { getRecommendations } from '@/api/locations'

import { LANGUAGE_NOTICE_PARAMETER, MISSING_HIKE_TRANSLATION } from '@/i18n/languageNotice'
import { routing } from '@/i18n/routing'
import { getHikeCollection, getOngoingHike } from '@/api/hikes'
import { featuredFilm, resolveFilm } from '@/config/featuredFilm'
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

  const [collection, ongoing, recommendations] = await Promise.all([
    getHikeCollection(locale).catch(() => []),
    getOngoingHike(locale),
    getRecommendations(locale).catch(() => null),
  ])
  const rows = publicRows(collection)
  const picks = (recommendations?.locations ?? [])
    .slice(0, 2)
    .filter((item) => item.location.published && item.location.name.trim())
    .map((item) => cardData(item))
  const film = resolveFilm(featuredFilm, locale)
  const selection = selectHighlights(rows, film, picks.length > 0)
  const [content, facts] = await Promise.all([
    homeEditorial(locale, selection.historical),
    ongoing?.slug && (ongoing.locale === locale || ongoing.announcement?.private_cover)
      ? ongoingFacts(locale, ongoing, rows)
      : undefined,
  ])

  return (
    <>
      {query[LANGUAGE_NOTICE_PARAMETER] === MISSING_HIKE_TRANSLATION && <LanguageNotice />}
      <HomeEntrance className={styles.entrance}>
        <Hero initialPhotoOrder={shuffleHeroPhotos()} facts={facts}>
          <Highlights
            locale={locale}
            selection={selection}
            film={film}
            pick={picks[0]}
            season={recommendations?.season}
            ongoing={Boolean(facts)}
          />
        </Hero>
        <div className={styles.body}>
          <HomeContent locale={locale} picks={picks} content={content} />
        </div>
      </HomeEntrance>
    </>
  )
}
