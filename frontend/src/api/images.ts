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

function fallbackCoverSources(
  digests: Record<'full' | 'desktop' | 'wide' | 'mobile' | 'card' | 'thumbnail', string>,
  terrain?: 'mountain',
) {
  const source = (kind: keyof typeof digests) => {
    const query = new URLSearchParams({ v: digests[kind] })
    if (kind !== 'full') {
      query.set('variant', kind)
    }
    if (terrain) {
      query.set('terrain', terrain)
    }

    return imageUrl(`/api/hikes/fallback/cover-image?${query}`)
  }
  const sources = {
    full: source('full'),
    desktop: source('desktop'),
    wide: source('wide'),
    mobile: source('mobile'),
    card: source('card'),
    thumbnail: source('thumbnail'),
  }

  return {
    ...sources,
    responsive: {
      960: sources.card,
      1600: sources.mobile,
      2560: sources.desktop,
      3840: sources.full,
    },
  } satisfies CoverSources
}

export const FALLBACK_COVER_SOURCES = fallbackCoverSources({
  full: 'fd58646752cee712bc1dae890e60a5b5aceb72002f595ae87515059ac4a22965',
  desktop: 'ecbcea0cc4f690831a12974402304dc64378e66bd9cf062819c899c3b62c15e5',
  wide: '9c75b2c9ee5f2eb3cdd827beb1efce6bc5d0a477a283229e34d29ced64bdb95b',
  mobile: '2c05fad78b8afd29e98ff8dd8742f25e6f7690e5b065b5d036abcf93b406c7f5',
  card: '7828e6356017155520ae4969c08dbfe8e92f150e7722753642f5b7c16f775b33',
  thumbnail: '83d06affc9a563364be1e2ac0ba2144b7baaddc8364d21b0bfa32ead498c867e',
})

export const MOUNTAIN_FALLBACK_COVER_SOURCES = fallbackCoverSources(
  {
    full: '41f1c5fb0b1280221656c92e35e7b5e94e7558d5460b8160fad311916971942d',
    desktop: '417de65bc7a287adf8cfd333591abbcce29e38c68cbfadca8b8e0bc7f606e110',
    wide: '258441637a54f34f26b796ee25a4d5d1d9cd9495ff710061f71c8561680c7918',
    mobile: 'a0678e71740a617d0635e0003d7bc51441c65dbc5f76ed74d2c23b52bf72d917',
    card: '6bd7dc462c537a3b1389cb6522b1cc64af512cfd275b3e447618ae6fc02e3ea3',
    thumbnail: '143542e44de2439188a7c0c624b6c39a21566e44d93b9929ed2459d3e4300fda',
  },
  'mountain',
)

export function fallbackCoverFor(mountainLocation?: boolean) {
  return mountainLocation ? MOUNTAIN_FALLBACK_COVER_SOURCES : FALLBACK_COVER_SOURCES
}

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
