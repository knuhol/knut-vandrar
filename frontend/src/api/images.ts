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
