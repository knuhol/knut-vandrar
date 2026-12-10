import type { Locale } from '@/i18n/routing'

type FeaturedFilm = {
  url: string
  thumbnail: string
  trailers: Partial<Record<Locale, string>>
}

export const featuredFilm: FeaturedFilm | null = {
  url: 'https://youtu.be/imJxg7T6Wn0',
  thumbnail: '/brand/featured-film.png',
  trailers: {
    en: 'https://www.youtube.com/shorts/__n3xcRHIF4',
    sv: 'https://www.youtube.com/shorts/0uu335aF4Tw',
    cs: 'https://www.youtube.com/shorts/-dOXNXAuROs',
  },
}
