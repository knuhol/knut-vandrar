'use client'

import { useCallback, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { AdminApp } from './AdminApp'
import type { DeploymentEnvironment } from './EnvironmentIndicator'
import type { ShortcutPlatform } from './ShortcutButton'
import { AdminNavigate } from './useAdminNavigate'
import { adminRoute } from '@/admin/routes'

export function AdminRouter({
  children,
  environment,
  shortcutPlatform,
}: {
  children: ReactNode
  environment: DeploymentEnvironment
  shortcutPlatform: ShortcutPlatform
}) {
  const pathname = usePathname()
  const router = useRouter()
  const navigate = useCallback(
    (href: string, replace = false) => {
      if (replace) {
        router.replace(href)
      } else {
        router.push(href)
      }
    },
    [router],
  )
  const route = adminRoute(pathname.split('/').slice(2))
  if (!route || (route.workspace === 'dev-tools' && environment !== 'local')) {
    return children
  }

  return (
    <AdminNavigate.Provider value={navigate}>
      <AdminApp
        route={route}
        environment={environment}
        navigateTo={navigate}
        shortcutPlatform={shortcutPlatform}
      />
    </AdminNavigate.Provider>
  )
}
