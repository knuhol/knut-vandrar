import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { AnalyticsPreference } from './AnalyticsPreference'
import styles from './optOut.module.scss'
import { Container } from '@/components/Container/Container'
import { Heading } from '@/components/Heading/Heading'
import { messages } from '@/i18n/messages'
import { getSavedLocale } from '@/i18n/savedLocale'
import { siteIdentity } from '@/config/site'
import { hasSession } from '@/admin/security'

const copy = messages.en.Site

export const metadata: Metadata = {
  title: `${copy.analyticsOptOut.title} · ${siteIdentity.name}`,
  robots: { index: false, follow: false },
}

export default async function AnalyticsOptOutPage() {
  if (!(await hasSession())) {
    redirect('/admin')
  }

  const locale = await getSavedLocale()

  return (
    <Container>
      <div className={`content-enter ${styles.content}`}>
        <Heading>{copy.analyticsOptOut.title}</Heading>
        <AnalyticsPreference messages={copy.analyticsOptOut} />
        <a href={`/${locale}`}>{copy.home}</a>
      </div>
    </Container>
  )
}
