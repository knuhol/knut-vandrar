'use client'

import { useCallback, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { AdminApp } from './AdminApp'
import { AdminShortcuts } from './AdminShortcuts'
import type { DeploymentEnvironment } from './EnvironmentIndicator/EnvironmentIndicator'
import type { ShortcutPlatform } from './ShortcutButton/ShortcutButton'
import { adminRoute } from '@/admin/routes'

export function AdminRouter({
  children,
  authenticated,
  environment,
  shortcutPlatform,
}: {
  children: ReactNode
  authenticated: boolean
  environment: DeploymentEnvironment
  shortcutPlatform: ShortcutPlatform
}) {
  const pathname = usePathname()
  const router = useRouter()
  const navigate = useCallback(
    (href: string, options?: { replace?: boolean }) => {
      if (options?.replace) {
        router.replace(href)
      } else {
        router.push(href)
      }
    },
    [router],
  )
  const route = adminRoute(pathname.split('/').slice(2))
  if (!authenticated || !route || (route.workspace === 'dev-tools' && environment !== 'local')) {
    return (
      <>
        <AdminShortcuts />
        {children}
      </>
    )
  }

  return (
    <AdminApp
      route={route}
      environment={environment}
      navigateTo={navigate}
      shortcutPlatform={shortcutPlatform}
    />
  )
}
