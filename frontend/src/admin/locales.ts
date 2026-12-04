export const adminTargetLocales = ['cs', 'sv'] as const
export const adminLocales = ['en', ...adminTargetLocales] as const

export type AdminTargetLocale = (typeof adminTargetLocales)[number]

const localeOrder: readonly string[] = adminLocales

export function adminLocaleRank(locale: string | null | undefined) {
  const index = localeOrder.indexOf(locale ?? '')
  return index < 0 ? localeOrder.length : index
}
