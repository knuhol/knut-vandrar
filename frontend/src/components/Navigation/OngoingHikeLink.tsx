'use client'

import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'

import { useHikeActivity } from '../HikeActivity'
import { LiveIndicator } from '../LiveIndicator/LiveIndicator'

import styles from './Navigation.module.scss'
import { getPathname, Link } from '@/i18n/navigation'
import type { Locale } from '@/i18n/routing'

export function OngoingHikeLink({
  locale,
  slug,
  sending,
}: {
  locale: Locale
  slug?: string
  sending?: boolean
}) {
  const t = useTranslations('Site')
  const pathname = usePathname()
  const activity = useHikeActivity()
  const target = slug ?? activity?.slug
  if (!target) {
    return null
  }
  const href = { pathname: '/hikes/[slug]', params: { slug: target } } as const
  const targetLocale = slug ? locale : (activity?.locale ?? locale)
  const live = sending ?? activity?.sending ?? false

  return (
    <Link
      href={href}
      locale={targetLocale === locale ? undefined : targetLocale}
      aria-current={pathname === getPathname({ locale: targetLocale, href }) ? 'page' : undefined}
      aria-label={t('ongoingHikeLink')}
      data-home-action="header_ongoing"
      data-link-kind="button"
      className={styles.ongoing}
    >
      <span className={styles.indicator} aria-hidden="true">
        {live ? <LiveIndicator /> : <span className={styles.dot} />}
      </span>
      <span className={styles.compact}>{t('ongoingHikeCompact')}</span>
      <span className={styles.full}>{t('ongoingHikeLink')}</span>
    </Link>
  )
}
