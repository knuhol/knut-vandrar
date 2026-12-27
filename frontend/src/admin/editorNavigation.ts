import { defaultListingSort, listingFilters, listingSorts, type ListingOptions } from './listings'
import { adminHref } from './routes'

type NavigableDirectory = 'hikes' | 'locations'

export function editorDirectoryContext(
  resource: NavigableDirectory,
  params: Pick<URLSearchParams, 'get'> | null,
) {
  const defaultSort = defaultListingSort(resource)
  const sort = params?.get('sort') ?? defaultSort
  const status = params?.get('status') ?? ''
  const statuses = listingFilters[resource]?.options ?? {}

  return {
    options: {
      sort: Object.hasOwn(listingSorts(resource), sort) ? sort : defaultSort,
      search: (params?.get('q') ?? '').trim().slice(0, 120),
      status: Object.hasOwn(statuses, status) ? status : '',
    },
    section: params?.get('section'),
  }
}

export function editorDirectoryHref(
  resource: NavigableDirectory,
  id: string,
  options: ListingOptions,
  section?: string,
) {
  const params = new URLSearchParams()
  if (options.sort !== defaultListingSort(resource)) {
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

  return adminHref(resource, id) + (query ? '?' + query : '')
}
