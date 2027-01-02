import type { Metadata } from 'next'
import { NextIntlClientProvider } from 'next-intl'

import './globals.css'
import '@/styles/publicLayout.scss'
import styles from './PublicLayout.module.scss'
import { ButtonLink } from '@/components/Button/Button'
import { MessagePage } from '@/components/MessagePage/MessagePage'
import { Header, Footer } from '@/components/Shell/Shell'
import { messages } from '@/i18n/messages'
import { getSavedLocale } from '@/i18n/savedLocale'
import { siteIdentity } from '@/config/site'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getSavedLocale()
  return {
    title: `${messages[locale].Site.pageNotFound} · ${siteIdentity.name}`,
    robots: { index: false, follow: false },
  }
}

export default async function GlobalNotFound() {
  const locale = await getSavedLocale()
  const t = messages[locale].Site

  return (
    <html lang={locale}>
      <body className={styles.page}>
        <PublicFontPreloads />
        <NextIntlClientProvider
          locale={locale}
          messages={messages[locale]}
          formats={{}}
          now={new Date()}
          timeZone={siteIdentity.timeZone}
        >
          <Header locale={locale} />
          <main id="content" className={`content-enter ${styles.notFound}`}>
            <MessagePage
              code="404"
              title={t.pageNotFound}
              description={t.pageNotFoundMessage}
              photoLocation={t.errorPhotoLocation}
            >
              <ButtonLink variant="primary" href="/">
                {t.home}
              </ButtonLink>
            </MessagePage>
          </main>
          <Footer locale={locale} />
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
