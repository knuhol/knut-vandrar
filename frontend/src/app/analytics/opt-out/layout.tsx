import styles from '../../PublicLayout.module.scss'
import { PublicFontPreloads } from '@/styles/PublicFontPreloads'
import { FocusIndicator } from '@/components/FocusIndicator'

import '../../globals.css'
import '@/styles/publicLayout.scss'

export default function AnalyticsOptOutLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={styles.page}>
        <PublicFontPreloads statistics={false} />
        <FocusIndicator />
        <main className={styles.content}>{children}</main>
      </body>
    </html>
  )
}
