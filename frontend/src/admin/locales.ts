export const adminTargetLocales = ['en', 'sv'] as const
export const EDITORIAL_SOURCE_LOCALE = 'cs'
export const adminLocales = [EDITORIAL_SOURCE_LOCALE, ...adminTargetLocales] as const

export type AdminTargetLocale = (typeof adminTargetLocales)[number]

const localeOrder: readonly string[] = adminLocales

export function adminLocaleRank(locale: string | null | undefined) {
  const index = localeOrder.indexOf(locale ?? '')
  return index < 0 ? localeOrder.length : index
}
