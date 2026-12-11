import type { Metadata } from 'next'
import { NextIntlClientProvider } from 'next-intl'

import '../globals.css'
import '@/styles/publicLayout.scss'
import { messages } from '@/i18n/messages'
import { body, heading } from '@/styles/fonts'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${heading.variable} ${body.variable} font-sans text-ink`}>
        <NextIntlClientProvider locale="en" messages={messages.en}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
