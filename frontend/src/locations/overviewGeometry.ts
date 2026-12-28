import type { Destination } from '@/api/locations'

export type LocationGeometries = Record<string, NonNullable<Destination['geometry']>>

const requests = new Map<string, Promise<LocationGeometries>>()

async function fetchGeometry(locale: string) {
  const query = new URLSearchParams({ locale })
  const response = await fetch(`/locationGeometry.json.gz?${query}`, {
    priority: 'low',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok || !response.body) {
    throw new Error('Could not load location geometry')
  }
  const geometry = new Response(response.body.pipeThrough(new DecompressionStream('gzip')))

  return (await geometry.json()) as LocationGeometries
}

export function loadOverviewGeometry(locale: string) {
  const pending = requests.get(locale)
  if (pending) {
    return pending
  }
  const request = fetchGeometry(locale).finally(() => {
    requests.delete(locale)
  })
  requests.set(locale, request)

  return request
}
