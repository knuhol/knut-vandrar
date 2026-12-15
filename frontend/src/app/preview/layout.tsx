import type { Metadata } from 'next'
import { NextIntlClientProvider } from 'next-intl'

import '../globals.css'
import '@/styles/publicLayout.scss'
import styles from '../PublicLayout.module.scss'
import { messages } from '@/i18n/messages'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={styles.base}>
        <PublicFontPreloads statistics={false} />
        <NextIntlClientProvider locale="en" messages={messages.en}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
