import type { Metadata } from 'next'
import { hasLocale, NextIntlClientProvider } from 'next-intl'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import styles from '../PublicLayout.module.scss'
import { Analytics } from './components/Analytics/Analytics'
import { HikeActivityProvider } from '@/components/HikeActivityProvider'
import { getOngoingHike } from '@/api/hikes'
import { adminApiHeaders } from '@/api/client'
import { ReadingNavigationProvider } from '@/components/ReadingNavigation'
import { FocusIndicator } from '@/components/FocusIndicator'

import '../globals.css'
import '@/styles/publicLayout.scss'
import '@/styles/developerTokens.css'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'
import { PageMotion } from '@/components/PageMotion'
import { Footer, Header } from '@/components/Shell/Shell'
import { routing } from '@/i18n/routing'
import { StructuredData } from '@/components/StructuredData'
import { identityData } from '@/seo/structuredData'
import { isIndexable, siteOrigin } from '@/seo/urls'
import { serverConfig } from '@/config/server'
import { siteIdentity } from '@/config/site'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params

  if (!hasLocale(routing.locales, locale)) {
    return {}
  }

  const t = await getTranslations({ locale, namespace: 'Site' })

  return {
    metadataBase: new URL(siteOrigin),
    title: { default: t('metadataTitle'), template: t('metadataTitleTemplate') },
    description: t('metadataDescription'),
    applicationName: siteIdentity.name,
    authors: [{ name: siteIdentity.author }],
    creator: siteIdentity.author,
    publisher: siteIdentity.name,
    // Let public pages opt in individually so a not-found response only emits Next's noindex.
    robots: isIndexable ? undefined : { index: false, follow: false },
    manifest: '/brand/site.webmanifest',
    icons: {
      icon: [
        { url: '/brand/favicon.ico' },
        { url: '/brand/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
        { url: '/brand/favicon-96x96.png', type: 'image/png', sizes: '96x96' },
      ],
      apple: [{ url: '/brand/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
  }
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }

  const [ongoingHike, adminHeaders] = await Promise.all([
    getOngoingHike(locale),
    serverConfig.deploymentEnvironment === 'local' ? adminApiHeaders() : undefined,
  ])

  return (
    <html lang={locale}>
      <body className={styles.page}>
        <PublicFontPreloads />
        <NextIntlClientProvider>
          <StructuredData data={identityData(locale)} />
          <PageMotion />
          <FocusIndicator />
          <ReadingNavigationProvider>
            <HikeActivityProvider
              locale={locale}
              initialHike={ongoingHike}
              adminPreview={Boolean(adminHeaders)}
            >
              <Header locale={locale} />
              <main id="content" className={styles.content}>
                {children}
              </main>
            </HikeActivityProvider>
            <Footer locale={locale} />
          </ReadingNavigationProvider>
          <Analytics config={serverConfig.analytics} />
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
