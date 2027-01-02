import { cookies } from 'next/headers'
import { hasLocale } from 'next-intl'
import { cache } from 'react'

import { routing } from '@/i18n/routing'

export const getAnalyticsLocale = cache(async () => {
  const saved = (await cookies()).get('NEXT_LOCALE')?.value

  return hasLocale(routing.locales, saved) ? saved : routing.defaultLocale
})
