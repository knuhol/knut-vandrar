import 'server-only'
import { cache } from 'react'
import { createClient, type NormalizeOAS, type FromSchema } from 'fets'
import { adminApiHeaders, client } from './client'
import type { openapi } from '@/generated/openapi'
import { serverConfig } from '@/config/server'
import { routing, type Locale } from '@/i18n/routing'
import type { NamedLocation } from '@/locations/routes'

type Api = NormalizeOAS<typeof openapi>
export type Destination = FromSchema<Api['components']['schemas']['Destination']>
const reader = createClient<Api>({
  endpoint: serverConfig.apiBaseUrl,
  globalParams: { cache: 'no-store' },
})

export const getLocationCards = cache(async (locale: Locale) => {
  const response = await reader['/api/locations/collection'].get({
    query: { locale, cards_only: true },
  })
  if (!response.ok) {
    throw new Error('Could not load locations')
  }

  return response.json()
})

export async function getRecommendations(locale: Locale) {
  const response = await reader['/api/locations/recommendations'].get({ query: { locale } })
  if (!response.ok) {
    throw new Error('Could not load recommendations')
  }

  return response.json()
}

// Use the light directory for neighbours and sitemaps. It omits geometry and media.
export const locationDirectory = cache(async (locale: Locale) => {
  const entries: NamedLocation[] = []
  let offset = 0
  let remaining = 1
  while (remaining > 0) {
    const response = await reader['/api/locations'].get({ query: { locale, offset, limit: 100 } })
    if (!response.ok) {
      throw new Error('Could not read location directory')
    }
    const { items, total } = await response.json()
    for (const { id, name, published } of items) {
      if (published) {
        entries.push({ id, name })
      }
    }
    offset += items.length
    remaining = items.length > 0 ? total - offset : 0
  }

  return entries.sort((a, b) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id))
})

export async function getPublicLocation(locale: Locale, id: string) {
  const response = await reader['/api/locations/{location_id}'].get({
    params: { location_id: id },
    query: { locale },
  })
  if (Number(response.status) === 404) {
    return undefined
  }
  if (!response.ok) {
    throw new Error('Could not read location')
  }
  const location = await response.json()

  return location.published ? { id: location.id, name: location.name } : undefined
}

export async function locationTranslations(currentLocale: Locale, current: NamedLocation) {
  const entries = await Promise.all(
    routing.locales.map(async (locale) => {
      const location =
        locale === currentLocale ? current : await getPublicLocation(locale, current.id)
      return location ? [{ locale, location }] : []
    }),
  )

  return entries.flat()
}

export const getDestination = cache(async (locale: Locale, id: string) => {
  const options = { params: { location_id: id }, query: { locale } }
  const response = await reader['/api/locations/{location_id}/destination'].get(options)
  if (response.ok) {
    return response.json()
  }
  if (Number(response.status) !== 404) {
    throw new Error('Could not load location')
  }
  const headers = await adminApiHeaders()
  if (headers) {
    return previewLocation(locale, id, headers)
  }

  return undefined
})

async function previewLocation(
  locale: Locale,
  id: string,
  headers: NonNullable<Awaited<ReturnType<typeof adminApiHeaders>>>,
) {
  const response = await client['/api/locations/{location_id}/preview'].get({
    headers,
    params: { location_id: id },
    query: { locale },
  })
  if (Number(response.status) === 404) {
    return undefined
  }
  if (!response.ok) {
    throw new Error('Could not load draft')
  }
  const item = await response.json()

  return item.location.published ? undefined : item
}

export async function draftLocations(locale: Locale) {
  const headers = await adminApiHeaders()
  if (!headers) {
    return []
  }
  const drafts: Destination[] = []
  // The authenticated list puts all unpublished locations first.
  for (let offset = 0; ;) {
    const response = await client['/api/locations'].get({ query: { locale, limit: 24, offset } })
    if (!response.ok) {
      throw new Error('Could not read drafts')
    }
    const { items, total } = await response.json()
    const previews = await Promise.all(
      items.filter((item) => !item.published).map(({ id }) => previewLocation(locale, id, headers)),
    )
    for (const preview of previews) {
      if (preview) {
        drafts.push(preview)
      }
    }
    offset += items.length
    if (items.length === 0 || offset >= total || items.length !== previews.length) {
      break
    }
  }

  return drafts.sort((a, b) => a.location.name.localeCompare(b.location.name, locale))
}

export async function locationGallery(item: Destination, locale: Locale) {
  const featured = item.featured ?? []
  if (!item.location.published || !item.gallery_count) {
    return { items: featured, total: featured.length }
  }
  const response = await reader['/api/locations/{location_id}/photos'].get({
    params: { location_id: item.location.id },
    query: { locale, limit: 24, offset: 0 },
  })
  if (!response.ok) {
    return { items: featured, total: featured.length }
  }
  const { items, total } = await response.json()

  return { items, total }
}
