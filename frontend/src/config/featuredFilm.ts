import type { Locale } from '@/i18n/routing'

export type FilmThumbnail = {
  src: string
  width: number
  height: number
}

type FeaturedFilm = {
  url: string
  thumbnail: FilmThumbnail
  trailers: Partial<Record<Locale, string>>
}

export const featuredFilm: FeaturedFilm | null = {
  url: 'https://youtu.be/imJxg7T6Wn0',
  thumbnail: { src: '/brand/featured-film.png', width: 720, height: 404 },
  trailers: {
    en: 'https://www.youtube.com/shorts/__n3xcRHIF4',
    sv: 'https://www.youtube.com/shorts/0uu335aF4Tw',
    cs: 'https://www.youtube.com/shorts/-dOXNXAuROs',
  },
}
