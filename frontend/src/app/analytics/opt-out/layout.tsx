import styles from '../../PublicLayout.module.scss'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'
import { FocusIndicator } from '@/components/FocusIndicator'
import { getSavedLocale } from '@/i18n/savedLocale'

import '../../globals.css'
import '@/styles/publicLayout.scss'

export default async function AnalyticsOptOutLayout({ children }: { children: React.ReactNode }) {
  const locale = await getSavedLocale()

  return (
    <html lang={locale}>
      <body className={styles.page}>
        <PublicFontPreloads statistics={false} />
        <FocusIndicator />
        <main className={styles.content}>{children}</main>
      </body>
    </html>
  )
}
