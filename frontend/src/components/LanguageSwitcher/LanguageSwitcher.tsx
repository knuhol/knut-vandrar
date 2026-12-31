'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { IconChevronDown as ChevronDown } from '@tabler/icons-react'

import { MenuItem } from '../MenuItem/MenuItem'
import { DropdownSurface } from '../DropdownSurface/DropdownSurface'
import { languageCountries } from '../Flag/Flag'
import { PublicFlag } from '../PublicFlag/PublicFlag'
import type { UIComponentProps } from '../uiComponentProps'

import styles from './LanguageSwitcher.module.scss'
import { retainNote } from '@/navigation/fieldNote'
import { trackHomeAction } from '@/analytics/umami'
import { usePathname } from '@/i18n/navigation'
import { routing } from '@/i18n/routing'
import type { Locale } from '@/i18n/routing'
import { useCharacterShortcutsEnabled } from '@/navigation/shortcutPreferences'
import { usePageShortcut } from '@/navigation/usePageShortcut'

function notFoundPage() {
  // The shared header stays mounted when the page beneath it renders a 404.
  return document.querySelector('#content [data-page-not-found]') !== null
}

function notFoundHref(locale: Locale) {
  return `/${locale}/404`
}

export function LanguageSwitcher({ locale }: UIComponentProps<{ locale: Locale }>) {
  const t = useTranslations('Site')
  const pathname = usePathname()
  const params = useParams()
  const characterShortcutsEnabled = useCharacterShortcutsEnabled()
  const router = useRouter()
  const trigger = useRef<HTMLButtonElement>(null)
  const [fromNotFound, setFromNotFound] = useState(false)
  const LanguageLink = fromNotFound ? 'a' : Link

  function languageHref(target: Locale, fallbackToHome = false) {
    const query = new URLSearchParams({ locale, target, pathname, params: JSON.stringify(params) })
    if (fallbackToHome) {
      query.set('fallback', 'home')
    }

    return `/api/language?${query.toString()}`
  }

  usePageShortcut('l', () => {
    const nextLocale =
      routing.locales[(routing.locales.indexOf(locale) + 1) % routing.locales.length]
    if (notFoundPage()) {
      window.location.assign(notFoundHref(nextLocale))
      return
    }

    retainNote()
    trackHomeAction('language_' + nextLocale, locale)
    router.push(languageHref(nextLocale, true), { scroll: false })
  })

  return (
    <DropdownMenu.Root
      onOpenChange={(open) => {
        if (open) {
          setFromNotFound(notFoundPage())
          trackHomeAction('header_language', locale)
        }
      }}
    >
      <DropdownMenu.Trigger
        ref={trigger}
        data-keyboard-focus-only=""
        className={styles.trigger}
        aria-label={t('language')}
        aria-keyshortcuts={characterShortcutsEnabled ? 'L' : undefined}
      >
        <PublicFlag country={languageCountries[locale]} />
        <span className={styles.full}>{t(`languages.${locale}`)}</span>
        <span className={styles.compact} aria-hidden="true">
          {locale.toUpperCase()}
        </span>
        <ChevronDown className={styles.icon} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownSurface
        align="end"
        sideOffset={8}
        onCloseAutoFocus={(event) => {
          // Radix restores focus with focus(), which can scroll the outgoing page.
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        }}
      >
        {routing.locales.map((language) => (
          <MenuItem key={language} active={language === locale} asChild>
            <LanguageLink
              href={fromNotFound ? notFoundHref(language) : languageHref(language)}
              {...(!fromNotFound && { prefetch: false, scroll: false })}
              data-home-action={'language_' + language}
              hrefLang={language}
              aria-current={language === locale ? 'true' : undefined}
              onClick={() => {
                retainNote()
                document.cookie = `NEXT_LOCALE=${language};path=/;max-age=31536000;SameSite=Lax`
              }}
            >
              <PublicFlag country={languageCountries[language]} />
              <span data-menu-label="">{t(`languages.${language}`)}</span>
            </LanguageLink>
          </MenuItem>
        ))}
      </DropdownSurface>
    </DropdownMenu.Root>
  )
}
