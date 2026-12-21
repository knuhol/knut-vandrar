import { publicConfig } from '@/config/public'

export function imageUrl(url: string, draft = false) {
  const parsed = new URL(url, 'http://internal')
  const path = parsed.pathname + parsed.search

  return draft
    ? path.replace(/^\/api\//, '/api/admin/backend/')
    : `${publicConfig.apiBaseUrl}${path}`
}

export type CoverSources = {
  full: string
  desktop: string
  wide?: string | null
  mobile: string
  card: string
  thumbnail?: string
  responsive?: Record<string, string>
}

function fallbackCoverUrl(digest: string, variant?: string) {
  const url = `/api/hikes/fallback/cover-image?v=${digest}`

  return imageUrl(variant ? `${url}&variant=${variant}` : url)
}

const fallbackVariants = {
  full: fallbackCoverUrl('fd58646752cee712bc1dae890e60a5b5aceb72002f595ae87515059ac4a22965'),
  desktop: fallbackCoverUrl(
    'ecbcea0cc4f690831a12974402304dc64378e66bd9cf062819c899c3b62c15e5',
    'desktop',
  ),
  wide: fallbackCoverUrl(
    '9c75b2c9ee5f2eb3cdd827beb1efce6bc5d0a477a283229e34d29ced64bdb95b',
    'wide',
  ),
  mobile: fallbackCoverUrl(
    '2c05fad78b8afd29e98ff8dd8742f25e6f7690e5b065b5d036abcf93b406c7f5',
    'mobile',
  ),
  card: fallbackCoverUrl(
    '7828e6356017155520ae4969c08dbfe8e92f150e7722753642f5b7c16f775b33',
    'card',
  ),
  thumbnail: fallbackCoverUrl(
    '83d06affc9a563364be1e2ac0ba2144b7baaddc8364d21b0bfa32ead498c867e',
    'thumbnail',
  ),
}

export const FALLBACK_COVER_SOURCES = {
  ...fallbackVariants,
  responsive: {
    960: fallbackVariants.card,
    1600: fallbackVariants.mobile,
    2560: fallbackVariants.desktop,
    3840: fallbackVariants.full,
  },
} satisfies CoverSources

export function coverSourceSet(cover: CoverSources | null, onlyUrls?: (string | undefined)[]) {
  return Object.entries(cover?.responsive ?? {})
    .filter(([, url]) => !onlyUrls || onlyUrls.includes(url))
    .map(([width, url]) => `${url} ${width}w`)
    .join(', ')
}

export function hikeCoverSources(hike: {
  published?: boolean
  cover_image_url?: string | null
  cover_sources?:
    | (Omit<CoverSources, 'desktop' | 'thumbnail'> & {
        desktop?: string | null
        thumbnail?: string | null
      })
    | null
}): CoverSources | null {
  if (hike.cover_sources) {
    const publicUrl = (url: string) => imageUrl(url, hike.published === false)
    return {
      full: publicUrl(hike.cover_sources.full),
      desktop: publicUrl(hike.cover_sources.desktop ?? hike.cover_sources.full),
      wide: hike.cover_sources.wide ? publicUrl(hike.cover_sources.wide) : null,
      mobile: publicUrl(hike.cover_sources.mobile),
      card: publicUrl(hike.cover_sources.card),
      thumbnail: hike.cover_sources.thumbnail ? publicUrl(hike.cover_sources.thumbnail) : undefined,
      responsive: hike.cover_sources.responsive
        ? Object.fromEntries(
            Object.entries(hike.cover_sources.responsive).map(([width, url]) => [
              width,
              publicUrl(url),
            ]),
          )
        : undefined,
    }
  }

  if (!hike.cover_image_url) {
    return null
  }

  const full = imageUrl(hike.cover_image_url, hike.published === false)

  return { full, desktop: full, mobile: `${full}?variant=mobile`, card: `${full}?variant=card` }
}
