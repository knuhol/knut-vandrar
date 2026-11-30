import { notFound } from 'next/navigation'

import { AdminApp } from '../ui/AdminApp'
import { EnvironmentIndicator } from '../ui/EnvironmentIndicator'
import { Login } from '../ui/Login'
import { adminRoute } from '@/admin/routes'
import { serverConfig } from '@/config/server'
import { hasSession } from '@/admin/security'

export const dynamic = 'force-dynamic'

export default async function AdminPage({ params }: PageProps<'/admin/[[...segments]]'>) {
  const route = adminRoute((await params).segments)
  if (!route) {
    notFound()
  }
  const authenticated = await hasSession()
  return (
    <>
      <EnvironmentIndicator
        environment={serverConfig.deploymentEnvironment}
        desktopWidth={authenticated ? 'sidebar' : 'full'}
      />
      {authenticated ? <AdminApp route={route} /> : <Login />}
    </>
  )
}
