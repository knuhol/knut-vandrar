export type NamedLocation = { id: string; name: string }

export function locationSlug({ id, name }: NamedLocation) {
  const title = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, '-')
    .replace(/^-|-$/g, '')
  return title ? `${title}-${id}` : id
}

export function locationId(slug: string) {
  return /(?:^|-)([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.exec(slug)?.[1]
}

export function locationHref(location: NamedLocation) {
  return { pathname: '/locations/[slug]', params: { slug: locationSlug(location) } } as const
}
