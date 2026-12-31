import { youtubeId } from '@/media/youtube'
import { routing, type Locale } from '@/i18n/routing'

export type FilmThumbnail = {
  src: string
  width: number
  height: number
}

export type FeaturedFilm = {
  metadata: {
    forYouTubeId: string
    title: Record<Locale, string>
    durationMinutes: number
    hikeId: string | null
  }
  url: string
  thumbnail: FilmThumbnail
  trailers: Partial<Record<Locale, string>>
}

export const featuredFilm: FeaturedFilm | null = {
  url: 'https://youtu.be/imJxg7T6Wn0',
  metadata: {
    forYouTubeId: 'imJxg7T6Wn0',
    title: {
      en: '14 days on Bergslagsleden',
      cs: '14 dní na Bergslagsleden',
      sv: '14 dagar på Bergslagsleden',
    },
    durationMinutes: 72,
    hikeId: 'ccdc51f5-89d8-4eec-bb91-a97cb7813cb6',
  },
  thumbnail: { src: '/brand/featured-film.png', width: 720, height: 404 },
  trailers: {
    en: 'https://www.youtube.com/shorts/__n3xcRHIF4',
    sv: 'https://www.youtube.com/shorts/0uu335aF4Tw',
    cs: 'https://www.youtube.com/shorts/-dOXNXAuROs',
  },
}

// Replace the entire record together. Verify the video card of the public hike
// before setting hikeId. A URL-only edit must never inherit editorial metadata.
export function resolveFilm(record: FeaturedFilm | null, locale: Locale) {
  if (
    !record?.metadata ||
    typeof record.metadata.title !== 'object' ||
    Object.is(record.metadata.title, null) ||
    !record.thumbnail.src.trim() ||
    record.thumbnail.width <= 0 ||
    record.thumbnail.height <= 0
  ) {
    return null
  }
  const { forYouTubeId, title, durationMinutes, hikeId } = record.metadata
  const videoId = youtubeId(record.url)
  if (
    !videoId ||
    videoId !== forYouTubeId ||
    !Number.isSafeInteger(durationMinutes) ||
    durationMinutes <= 0 ||
    !routing.locales.every((key) => typeof title[key] === 'string' && title[key].trim()) ||
    (hikeId !== null &&
      (typeof hikeId !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hikeId)))
  ) {
    return null
  }
  const url = record.trailers[locale]
  const trailer = url && URL.parse(url)?.protocol === 'https:' && youtubeId(url) ? url : undefined

  return {
    videoId,
    title: title[locale],
    durationMinutes,
    hikeId,
    thumbnail: record.thumbnail,
    trailer,
  }
}

export type Film = NonNullable<ReturnType<typeof resolveFilm>>
