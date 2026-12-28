import type { MetadataRoute } from 'next'

import {
  locationsPath,
  locationsLanguages,
  locationPath,
  absoluteUrl,
  homePath,
  homeLanguages,
  hikeLanguages,
  hikesLanguages,
  hikesPath,
} from './urls'
import { locationDirectory } from '@/api/locations'
import { getPageDiscovery } from '@/api/pages'
import { staticPages } from '@/content/staticPages'
import { getPathname } from '@/i18n/navigation'
import { getHikeDiscovery } from '@/api/hikes'
import { routing } from '@/i18n/routing'

const HIKES_PER_SITEMAP = 1000
const DISCOVERY_PAGE_SIZE = 100

type SitemapSource = {
  count: () => Promise<number>
  entries: (page: number) => Promise<MetadataRoute.Sitemap>
}

// New public page types register their discovery here; route handlers stay generic.
const sources: Record<string, SitemapSource> = {
  pages: {
    count: () => Promise.resolve(1),
    entries: async () => {
      const pages = (await getPageDiscovery()).filter((page) => page.indexable)
      const languages = new Map<string, Record<string, string>>()
      for (const page of pages) {
        const alternatives = languages.get(page.page_key) || {}
        alternatives[page.locale] = absoluteUrl(
          getPathname({ locale: page.locale, href: staticPages[page.page_key].href }),
        )
        languages.set(page.page_key, alternatives)
      }

      return [
        ...routing.locales.map((locale) => ({
          url: absoluteUrl(homePath(locale)),
          alternates: { languages: { ...homeLanguages(), 'x-default': absoluteUrl('/') } },
        })),
        ...routing.locales.map((locale) => ({
          url: absoluteUrl(hikesPath(locale)),
          alternates: { languages: hikesLanguages() },
        })),
        ...pages.map((page) => ({
          url: absoluteUrl(
            getPathname({ locale: page.locale, href: staticPages[page.page_key].href }),
          ),
          alternates: { languages: languages.get(page.page_key) },
        })),
      ]
    },
  },
  locations: {
    count: () => Promise.resolve(1),
    entries: async () => {
      const directories = await Promise.all(
        routing.locales.map((locale) => locationDirectory(locale)),
      )
      const languages = new Map<string, Record<string, string>>()
      for (const [index, entries] of directories.entries()) {
        const locale = routing.locales[index]
        for (const entry of entries) {
          const links = languages.get(entry.id) ?? {}
          links[locale] = absoluteUrl(locationPath(locale, entry))
          languages.set(entry.id, links)
        }
      }

      return [
        ...routing.locales.map((locale) => ({
          url: absoluteUrl(locationsPath(locale)),
          alternates: { languages: locationsLanguages() },
        })),
        ...[...languages.values()].flatMap((links) =>
          Object.values(links).map((url) => ({ url, alternates: { languages: links } })),
        ),
      ]
    },
  },
  hikes: {
    count: async () => Math.ceil((await getHikeDiscovery(0, 1)).total / HIKES_PER_SITEMAP),
    entries: async (page) => {
      const entries: MetadataRoute.Sitemap = []
      const start = page * HIKES_PER_SITEMAP
      for (let offset = start; offset < start + HIKES_PER_SITEMAP; offset += DISCOVERY_PAGE_SIZE) {
        const batch = await getHikeDiscovery(offset, DISCOVERY_PAGE_SIZE)
        for (const hike of batch.items) {
          const languages = hikeLanguages(hike.translations)
          for (const url of Object.values(languages)) {
            entries.push({ url, alternates: { languages } })
          }
        }
        if (
          offset + batch.items.length >= batch.total ||
          batch.items.length < DISCOVERY_PAGE_SIZE
        ) {
          break
        }
      }

      return entries
    },
  },
}

export function escapeXml(value: string) {
  return value.replace(
    /[<>&"']/g,
    (character) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character] ||
      character,
  )
}

export async function sitemapIndex() {
  const groups = await Promise.all(
    Object.entries(sources).map(async ([name, source]) => {
      const count = await source.count()
      return Array.from(
        { length: count },
        (_, page) =>
          `<sitemap><loc>${escapeXml(absoluteUrl(`/sitemaps/${name}-${String(page)}.xml`))}</loc></sitemap>`,
      ).join('')
    }),
  )
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${groups.join('')}</sitemapindex>`
}

export async function sitemapDocument(filename: string) {
  const match = /^([a-z]+)-(0|[1-9]\d*)\.xml$/.exec(filename)
  if (!match || !Object.hasOwn(sources, match[1]) || !Number.isSafeInteger(Number(match[2]))) {
    return undefined
  }
  const source = sources[match[1]]
  const page = Number(match[2])
  if (page >= (await source.count())) {
    return undefined
  }
  const entries = await source.entries(page)
  const urls = entries
    .map((entry) => {
      const alternates = Object.entries(entry.alternates?.languages || {})
        .map(
          ([language, url]) =>
            `<xhtml:link rel="alternate" hreflang="${escapeXml(language)}" href="${escapeXml(String(url))}"/>`,
        )
        .join('')
      return `<url><loc>${escapeXml(entry.url)}</loc>${alternates}</url>`
    })
    .join('')

  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>`
}

export function xmlResponse(body: string) {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=300',
    },
  })
}
