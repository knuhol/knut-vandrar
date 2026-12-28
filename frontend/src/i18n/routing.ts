import { defineRouting } from 'next-intl/routing'

export const routing = defineRouting({
  locales: ['sv', 'en', 'cs'],
  defaultLocale: 'en',
  localePrefix: 'always',
  // Slugs and availability come from stored translations, not URL substitution.
  alternateLinks: false,
  pathnames: {
    '/': '/',
    '/privacyPolicy': { sv: '/integritetspolicy', en: '/privacy-policy', cs: '/ochrana-soukromi' },
    '/translationNotes': {
      en: '/translation-notes',
      sv: '/oversattningsanteckningar',
      cs: '/poznamky-k-terminologii',
    },
    '/about': { sv: '/om-mig', en: '/about', cs: '/o-mne' },
    '/locations': { en: '/locations', sv: '/platser', cs: '/lokality' },
    '/locations/[slug]': { en: '/locations/[slug]', sv: '/platser/[slug]', cs: '/lokality/[slug]' },
    '/hikes': { sv: '/vandringar', en: '/hikes', cs: '/hiky' },
    '/hikes/[slug]': { sv: '/vandringar/[slug]', en: '/hikes/[slug]', cs: '/hiky/[slug]' },
  },
})

export type Locale = (typeof routing.locales)[number]
