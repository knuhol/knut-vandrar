import type { Locale } from '@/i18n/routing'

export function typography(locale: Locale, text: string) {
  if (locale !== 'cs') {
    return text
  }
  return text
    .replace(/(^|\s)([ksvzou]) /giu, '$1$2\u{A0}')
    .replace('z\u{A0}první ruky', 'z\u{A0}první\u{A0}ruky')
}
