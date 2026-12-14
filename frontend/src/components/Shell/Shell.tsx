import { getTranslations } from 'next-intl/server'

import { Navigation } from '../Navigation/Navigation'
import { OngoingHikeLink } from '../Navigation/OngoingHikeLink'
import { SiteHeader } from '../SiteHeader/SiteHeader'
import { Logo } from '../Logo/Logo'
import { LanguageSwitcher } from '../LanguageSwitcher/LanguageSwitcher'
import { KeyboardShortcuts } from '../KeyboardShortcuts/KeyboardShortcuts'
import { Container } from '../Container/Container'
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
      <a className={styles.skip} href="#content">
        {t('skip')}
      </a>
      <SiteHeader
        brand={
          <Link data-link-kind="brand" href="/" locale={locale} className={styles.home}>
            <Logo variant={logoVariant} size="header" locale={locale} />
          </Link>
        }
        brandIcon={
          <Link data-link-kind="brand" href="/" locale={locale} className={styles.home}>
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
      <Container>
        <div className={styles.footerContent}>
          <div className={styles.identity}>
            <Link data-link-kind="brand" href="/" locale={locale} className={styles.signature}>
              <Logo size="compact" variant="monochromatic" locale={locale} />
            </Link>
            <p className={styles.tagline}>{t('footer')}</p>
          </div>

          <div className={styles.resources}>
            <a className="link-dotted" href={softwareLinks.source}>
              {t('sourceCode')}
            </a>
            <a className="link-dotted" href={softwareLinks.license}>
              {t('softwareLicense')}
            </a>
            <Link
              href={staticPages[PageKey.PrivacyPolicy].href}
              locale={locale}
              className="link-dotted"
            >
              {t('privacyPolicy')}
            </Link>
            <KeyboardShortcuts />
          </div>

          <div className={styles.credits}>
            <span>{t('copyright', { year: new Date().getFullYear() })}</span>
            <p>{t('softwareLicenseNotice')}</p>
          </div>
        </div>
      </Container>
    </footer>
  )
}
