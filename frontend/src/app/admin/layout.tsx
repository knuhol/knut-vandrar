import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter'
import { AdminRouter } from './ui/AdminRouter'
import { AdminTheme } from './ui/AdminTheme/AdminTheme'
import { hasSession } from '@/admin/security'
import { serverConfig } from '@/config/server'

import './admin.css'
import './fonts.scss'
import '@/styles/developerTokens.css'

import { FocusIndicator } from '@/components/FocusIndicator'
import messages from '@/admin/messages/en.json'

export const metadata: Metadata = {
  title: messages.knutVandrarAdmin,
  robots: { index: false, follow: false },
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [authenticated, requestHeaders] = await Promise.all([hasSession(), headers()])
  const platform =
    requestHeaders.get('sec-ch-ua-platform') ?? requestHeaders.get('user-agent') ?? ''
  const shortcutPlatform = /macintosh|macos|mac os/i.test(platform) ? 'mac' : 'other'

  return (
    <html lang="en">
      <body className="admin-theme">
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <AdminTheme>
            <FocusIndicator />
            <AdminRouter
              authenticated={authenticated}
              environment={serverConfig.deploymentEnvironment}
              shortcutPlatform={shortcutPlatform}
            >
              {children}
            </AdminRouter>
          </AdminTheme>
        </AppRouterCacheProvider>
      </body>
    </html>
  )
}
