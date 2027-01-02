import styles from '../../PublicLayout.module.scss'
import { getAnalyticsLocale } from './locale'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'
import { FocusIndicator } from '@/components/FocusIndicator'

import '../../globals.css'
import '@/styles/publicLayout.scss'

export default async function AnalyticsOptOutLayout({ children }: { children: React.ReactNode }) {
  const locale = await getAnalyticsLocale()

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
