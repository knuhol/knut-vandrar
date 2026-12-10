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

export const getHike = cache(async (locale: Locale, slug: string, includePageContent = false) => {
  const response = await client['/api/hikes/{locale}/{slug}'].get({
    params: { locale, slug },
    query: includePageContent ? { include_page_content: true } : undefined,
  })

  if (response.status === 404) {
    return undefined
  }
  if (!response.ok) {
    throw new Error('Could not load hike')
  }

  return response.json()
})

export const getOngoingHike = cache(async (locale: Locale) => {
  try {
    const response = await client['/api/hikes/ongoing'].get({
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

export async function getPhotos(hikeId: string, locale: Locale, offset = 0) {
  const response = await client['/api/hikes/{hike_id}/photos'].get({
    params: { hike_id: hikeId },
    query: { locale, limit: 24, offset },
  })
  if (!response.ok) {
    throw new Error('Could not load gallery')
  }
  return response.json()
}

export const getHikePage = cache(async (locale: Locale, slug: string) => {
  const hike = await getHike(locale, slug, true)
  if (!hike) {
    return undefined
  }

  // Keep the first render complete while the frontend and API are on different versions.
  const [{ items, total }, neighbors] = await Promise.all([
    hike.page_content?.gallery ?? getPhotos(hike.id, locale),
    hike.page_content?.neighbors ?? getHikeNeighbors(hike.id, locale),
  ])
  const gallery: HikeGalleryPage = {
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
  return { hike, gallery, neighbors }
})

export const getHikeNeighbors = cache(async (hikeId: string, locale: Locale) => {
  const response = await client['/api/hikes/{hike_id}/neighbors/{locale}'].get({
    params: { hike_id: hikeId, locale },
  })
  if (!response.ok) {
    throw new Error('Could not load adjacent hikes')
  }
  return response.json()
})
