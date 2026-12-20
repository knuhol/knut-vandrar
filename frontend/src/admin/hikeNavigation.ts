import { DEFAULT_HIKE_SORT, listingFilters, listingSorts, type ListingOptions } from './listings'
import { adminHref } from './routes'

export function hikeEditorContext(params: Pick<URLSearchParams, 'get'> | null) {
  const sort = params?.get('sort') ?? DEFAULT_HIKE_SORT
  const status = params?.get('status') ?? ''
  const statuses = listingFilters.hikes?.options ?? {}

  return {
    options: {
      sort: Object.hasOwn(listingSorts('hikes'), sort) ? sort : DEFAULT_HIKE_SORT,
      search: (params?.get('q') ?? '').trim().slice(0, 120),
      status: Object.hasOwn(statuses, status) ? status : '',
    },
    section: params?.get('section'),
  }
}

export function hikeEditorHref(id: string, options: ListingOptions, section?: string) {
  const params = new URLSearchParams()
  if (options.sort !== DEFAULT_HIKE_SORT) {
    params.set('sort', options.sort)
  }
  if (options.search.trim()) {
    params.set('q', options.search.trim())
  }
  if (options.status) {
    params.set('status', options.status)
  }
  if (section) {
    params.set('section', section)
  }
  const query = params.toString()

  return adminHref('hikes', id) + (query ? '?' + query : '')
}
