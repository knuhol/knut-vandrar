import messages from './messages/en.json'
import { staticPages, type PageKey } from '@/content/staticPages'
import { getPathname } from '@/i18n/navigation'
import { routing } from '@/i18n/routing'

export function pageLocaleIdentity(key: unknown, language: unknown) {
  const locale = routing.locales.find((value) => value === language)
  if (typeof key !== 'string' || !Object.hasOwn(staticPages, key) || !locale) {
    return
  }
  const page = key as PageKey

  return {
    locale,
    language: messages.entityList.languages[locale],
    page: messages.entityList.pageNames[page],
    pathname: getPathname({ locale, href: staticPages[page].href }),
  }
}
