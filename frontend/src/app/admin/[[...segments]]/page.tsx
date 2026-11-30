import { notFound } from 'next/navigation'

import { AdminApp } from '../ui/AdminApp'
import { Login } from '../ui/Login'
import { adminRoute } from '@/admin/routes'
import { hasSession } from '@/admin/security'

export const dynamic = 'force-dynamic'

export default async function AdminPage({ params }: PageProps<'/admin/[[...segments]]'>) {
  const route = adminRoute((await params).segments)
  if (!route) {
    notFound()
  }
  return (await hasSession()) ? <AdminApp route={route} /> : <Login />
}
