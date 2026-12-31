import 'server-only'

import { cache } from 'react'
import { createClient, type FromSchema, type NormalizeOAS } from 'fets'

import { adminApiHeaders, client } from './client'

import type { Locale } from '@/i18n/routing'
import { serverConfig } from '@/config/server'
import type { openapi } from '@/generated/openapi'

type Api = NormalizeOAS<typeof openapi>
type Schemas = Api['components']['schemas']

const publicHikes = createClient<Api>({
  endpoint: serverConfig.apiBaseUrl,
  globalParams: { cache: 'no-store' },
})

export type CollectionHike = FromSchema<Schemas['CollectionHikeRead']>

export const getHikeCollection = cache(async (locale: Locale) => {
  const response = await publicHikes['/api/hikes/collection'].get({ query: { locale } })
  if (!response.ok) {
    throw new Error('Could not load hikes')
  }

  return response.json()
})

export async function getDraftHikeCollection(locale: Locale) {
  const headers = await adminApiHeaders()
  if (!headers) {
    return []
  }
  const response = await client['/api/hikes/collection-drafts'].get({ query: { locale }, headers })
  if (!response.ok) {
    throw new Error('Could not load draft hikes')
  }

  return response.json()
}

export const getHike = cache(
  async (locale: Locale, slug: string, scope: 'viewer' | 'public' = 'viewer') => {
    const reader = scope === 'public' ? publicHikes : client
    const response = await reader['/api/hikes/{locale}/{slug}'].get({
      params: { locale, slug },
    })

    if (response.status === 404) {
      return undefined
    }
    if (!response.ok) {
      throw new Error('Could not load hike')
    }

    return response.json()
  },
)

// The ongoing endpoint includes private replays only for an authenticated LOCAL viewer.
export const getOngoingHike = cache(async (locale: Locale) => {
  try {
    const reader = serverConfig.deploymentEnvironment === 'local' ? client : publicHikes
    const response = await reader['/api/hikes/ongoing'].get({
      query: { locale, include_announcement: true },
    })

    return response.ok ? await response.json() : null
  } catch {
    return null
  }
})

export async function getHikeDiscovery(offset = 0, limit = 100) {
  const response = await client['/api/discovery/hikes'].get({ query: { offset, limit } })
  if (!response.ok) {
    throw new Error('Could not load hike URLs')
  }

  return response.json()
}

export type Hike = NonNullable<Awaited<ReturnType<typeof getHike>>>
export type HikeSummary = FromSchema<Schemas['HikeSummaryRead']>
export type HikeGalleryPhoto = Pick<
  FromSchema<Schemas['PhotoRead']>,
  | 'id'
  | 'width'
  | 'height'
  | 'featured'
  | 'thumbnail_url'
  | 'image_url'
  | 'sources'
  | 'alt'
  | 'caption'
>
export type HikeGalleryPage = { items: HikeGalleryPhoto[]; total: number }
export type HikeNeighbors = FromSchema<Schemas['HikeNeighborsRead']>

export async function getPhotos(
  hikeId: string,
  locale: Locale,
  offset = 0,
  scope: 'viewer' | 'public' = 'viewer',
) {
  const reader = scope === 'public' ? publicHikes : client
  const response = await reader['/api/hikes/{hike_id}/photos'].get({
    params: { hike_id: hikeId },
    query: { locale, limit: 24, offset },
  })
  if (!response.ok) {
    throw new Error('Could not load gallery')
  }

  return response.json()
}

// Navigation and the initial gallery share one viewer-scoped page per render.
export const getHikeGallery = cache(
  async (hikeId: string, locale: Locale): Promise<HikeGalleryPage | undefined> => {
    // Pass only presentation fields across the client boundary, including in editor preview.
    const page = await getPhotos(hikeId, locale).catch(() => undefined)
    if (!page) {
      return undefined
    }
    const { items, total } = page

    return {
      total,
      items: items.map(
        ({
          id,
          width,
          height,
          featured = false,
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
          alt,
          caption,
        }),
      ),
    }
  },
)

export const getHikeNeighbors = cache(async (hikeId: string, locale: Locale) => {
  const response = await client['/api/hikes/{hike_id}/neighbors/{locale}'].get({
    params: { hike_id: hikeId, locale },
  })
  if (!response.ok) {
    throw new Error('Could not load adjacent hikes')
  }

  return response.json()
})

export async function getPublicPhoto(hikeId: string, photoId: string, locale: Locale) {
  let offset = 0
  let total = Infinity
  while (offset < total) {
    const page = await getPhotos(hikeId, locale, offset, 'public')
    const photo = page.items.find((item) => item.hike_id === hikeId && item.id === photoId)
    if (photo) {
      return photo
    }
    offset += page.items.length
    total = page.total
    if (page.items.length === 0) {
      break
    }
  }
}

export async function getPlannedMap(
  hikeId: string,
  locale: Locale,
  scope: 'public' | 'viewer' = 'public',
) {
  const reader = scope === 'public' ? publicHikes : client
  const response = await reader['/api/hikes/{hike_id}/planned-map'].get({
    params: { hike_id: hikeId },
    query: { locale },
  })
  if (!response.ok) {
    return undefined
  }
  const plan = await response.json()
  if (plan.tracking_only) {
    return undefined
  }

  return plan
}
