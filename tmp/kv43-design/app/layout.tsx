import localFont from 'next/font/local'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter'
import { AdminTheme } from '@/app/admin/ui/AdminTheme'
import { FocusIndicator } from '@/components/FocusIndicator'
import '@/app/admin/admin.css'

const roboto = localFont({ src: './Roboto.woff2', variable: '--font-admin-roboto', weight: '100 900' })
export const metadata = { title: 'Kungsleden 2027 · General · Local prototype', robots: { index: false } }

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`admin-theme ${roboto.variable}`}>
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <AdminTheme><FocusIndicator />{children}</AdminTheme>
        </AppRouterCacheProvider>
      </body>
    </html>
  )
}
