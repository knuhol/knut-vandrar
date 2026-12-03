import { notFound } from 'next/navigation'

import { AdminApp } from '../ui/AdminApp'
import { Login } from '../ui/Login'
import { adminRoute } from '@/admin/routes'
import { serverConfig } from '@/config/server'
import { hasSession } from '@/admin/security'

export const dynamic = 'force-dynamic'

export default async function AdminPage({ params }: PageProps<'/admin/[[...segments]]'>) {
  const route = adminRoute((await params).segments)
  const environment = serverConfig.deploymentEnvironment
  if (!route || (route.workspace === 'dev-tools' && environment !== 'local')) {
    notFound()
  }
  const authenticated = await hasSession()
  return authenticated ? (
    <AdminApp route={route} environment={environment} />
  ) : (
    <Login environment={environment} />
  )
}
