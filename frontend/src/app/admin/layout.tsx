import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Roboto } from 'next/font/google'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter'
import { AdminRouter } from './ui/AdminRouter'
import { AdminTheme } from './ui/AdminTheme'
import { hasSession } from '@/admin/security'
import { serverConfig } from '@/config/server'

import './admin.css'
import '@/styles/developerTokens.css'

import { FocusIndicator } from '@/components/FocusIndicator'
import messages from '@/admin/messages/en.json'

const roboto = Roboto({
  // Keep the admin font out of the public routes' generated preload manifest.
  preload: false,
  weight: ['300', '400', '500', '700'],
  variable: '--font-admin-roboto',
  display: 'swap',
})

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
      <body className={`admin-theme ${roboto.variable}`}>
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <AdminTheme>
            <FocusIndicator />
            {authenticated ? (
              <AdminRouter
                environment={serverConfig.deploymentEnvironment}
                shortcutPlatform={shortcutPlatform}
              >
                {children}
              </AdminRouter>
            ) : (
              children
            )}
          </AdminTheme>
        </AppRouterCacheProvider>
      </body>
    </html>
  )
}
