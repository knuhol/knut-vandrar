import { randomInt } from 'node:crypto'
import { getTranslations } from 'next-intl/server'

import { Navigation } from '../Navigation/Navigation'
import { OngoingHikeLink } from '../Navigation/OngoingHikeLink'
import { SiteHeader } from '../SiteHeader/SiteHeader'
import { Logo } from '../Logo/Logo'
import { LanguageSwitcher } from '../LanguageSwitcher/LanguageSwitcher'
import { KeyboardShortcuts } from '../KeyboardShortcuts/KeyboardShortcuts'
import { SocialLinks } from '../SocialLinks/SocialLinks'
import type { UIComponentProps } from '../uiComponentProps'
import styles from './Shell.module.scss'

import { Link } from '@/i18n/navigation'
import type { Locale } from '@/i18n/routing'
import { serverConfig } from '@/config/server'
import { softwareLinks } from '@/config/site'
import { PageKey, staticPages } from '@/content/staticPages'

const logoVariants = {
  local: 'monochromaticForest',
  dev: 'monochromaticOrange',
  prod: 'standard',
} as const

export async function Header({ locale }: UIComponentProps<{ locale: Locale }>) {
  const t = await getTranslations({ locale, namespace: 'Site' })
  const logoVariant = logoVariants[serverConfig.deploymentEnvironment]

  return (
    <>
      <a data-home-action="header_skip" className={styles.skip} href="#content">
        {t('skip')}
      </a>
      <SiteHeader
        brand={
          <Link
            data-home-action="header_brand"
            data-link-kind="brand"
            href="/"
            locale={locale}
            className={styles.home}
          >
            <Logo variant={logoVariant} size="header" locale={locale} />
          </Link>
        }
        brandIcon={
          <Link
            data-home-action="header_brand"
            data-link-kind="brand"
            href="/"
            locale={locale}
            className={styles.home}
          >
            <Logo variant={logoVariant} size="icon" locale={locale} />
          </Link>
        }
        navigation={<Navigation locale={locale} />}
        languages={<LanguageSwitcher locale={locale} />}
        hikeAction={<OngoingHikeLink locale={locale} />}
      />
    </>
  )
}

export async function Footer({ locale }: { locale?: Locale }) {
  const t = locale
    ? await getTranslations({ locale, namespace: 'Site' })
    : await getTranslations('Site')

  return (
    <footer className={styles.footer}>
      <div className={styles.footerContent}>
        <div
          className={styles.camp}
          aria-hidden="true"
          data-tent={randomInt(2) === 0 ? 'open' : 'closed'}
        />
        <div className={styles.identity}>
          <Link
            data-link-kind="brand"
            data-home-action="footer_home"
            href="/"
            locale={locale}
            className={styles.signature}
          >
            <Logo size="compact" variant="monochromatic" locale={locale} />
          </Link>
          <p className={styles.tagline}>{t('footer')}</p>
        </div>
        <div className={styles.links}>
          <nav aria-label={t('footerNavigation')}>
            <Link data-home-action="footer_hikes" href="/hikes" locale={locale}>
              {t('hikes')}
            </Link>
            <Link data-home-action="footer_locations" href="/locations" locale={locale}>
              {t('locations.title')}
            </Link>
            <Link data-home-action="footer_about" href="/about" locale={locale}>
              {locale === 'cs' ? t('aboutMe').replace(' ', '\u{A0}') : t('aboutMe')}
            </Link>
          </nav>
          <SocialLinks profiles={['youtube', 'instagram']} footer />
        </div>
        <div className={styles.credits}>
          <span>{t('copyright', { year: new Date().getFullYear() })}</span>
          <div className={styles.resources}>
            <div>
              <Link
                data-home-action="footer_privacy"
                href={staticPages[PageKey.PrivacyPolicy].href}
                locale={locale}
              >
                {t('privacyPolicy')}
              </Link>
              <KeyboardShortcuts />
            </div>
            <div>
              <a data-home-action="footer_source" href={softwareLinks.source}>
                {t('sourceCode')}
              </a>
              <a data-home-action="footer_license" href={softwareLinks.license}>
                {t('softwareLicense')}
              </a>
            </div>
          </div>
          <p>{t('softwareLicenseNotice')}</p>
        </div>
      </div>
    </footer>
  )
}
