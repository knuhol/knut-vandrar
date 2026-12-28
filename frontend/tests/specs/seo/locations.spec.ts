import { createTranslator } from 'next-intl'
import { generateMetadata } from '@/app/[locale]/locations/page'
import { hasSession } from '@/admin/security'
import { messages } from '@/i18n/messages'
import type { Locale } from '@/i18n/routing'

jest.mock('server-only', () => ({}))
jest.mock('@/admin/security', () => ({ hasSession: jest.fn() }))
jest.mock('@/api/locations', () => ({}))
jest.mock('@/app/[locale]/locations/Discovery', () => ({}))
jest.mock('@/config/server', () => ({
  serverConfig: { deploymentEnvironment: 'prod', siteOrigin: 'https://knut.vandrar.se' },
}))
jest.mock('next-intl/server', () => ({
  getTranslations: ({ locale }: { locale: Locale }) =>
    createTranslator({ locale, messages: messages[locale], namespace: 'Site' }),
}))

test.each([
  ['sv', '/sv/platser'],
  ['cs', '/cs/lokality'],
  ['en', '/en/locations'],
] as const)('keeps %s collection metadata when an editor can see drafts', async (locale, path) => {
  const params = Promise.resolve({ locale })
  const canonical = 'https://knut.vandrar.se' + path
  const title = messages[locale].Site.locations.heading + ' · Knut vandrar'
  const image = 'https://knut.vandrar.se/brand/sharing/' + locale + '.png'
  jest.mocked(hasSession).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const published = await generateMetadata({ params })
  expect(published).toMatchObject({
    title: { absolute: title },
    description: messages[locale].Site.locations.metaDescription,
    alternates: { canonical, languages: { [locale]: canonical } },
    robots: { index: true, follow: true },
    openGraph: { title, url: canonical, images: [{ url: image }] },
    twitter: { title, images: [{ url: image }] },
  })
  expect(await generateMetadata({ params })).toEqual({
    ...published,
    robots: { index: false, follow: false },
  })
})
