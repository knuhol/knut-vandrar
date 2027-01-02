import { cookies } from 'next/headers'
import { hasLocale } from 'next-intl'
import { cache } from 'react'

import { routing } from './routing'

export const getSavedLocale = cache(async () => {
  const saved = (await cookies()).get('NEXT_LOCALE')?.value

  return hasLocale(routing.locales, saved) ? saved : routing.defaultLocale
})
