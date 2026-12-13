'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { Box, Link, Typography } from '@mui/material'
import { IconChevronRight } from '@tabler/icons-react'
import styles from './AdminBreadcrumbs.module.scss'

import messages from '@/admin/messages/en.json'
import {
  adminBreadcrumbLabel,
  adminBreadcrumbRoute,
  type AdminBreadcrumbLink,
  type AdminRoute,
} from '@/admin/routes'

const BreadcrumbRoute = createContext<ReturnType<typeof adminBreadcrumbRoute>>(undefined)

export function AdminBreadcrumbProvider({
  route,
  children,
}: {
  route: AdminRoute
  children: ReactNode
}) {
  return (
    <BreadcrumbRoute.Provider value={adminBreadcrumbRoute(route)}>
      {children}
    </BreadcrumbRoute.Provider>
  )
}

export function AdminBreadcrumbs({
  savedName,
  additionalAncestors = [],
}: {
  savedName?: string
  additionalAncestors?: readonly AdminBreadcrumbLink[]
}) {
  const route = useContext(BreadcrumbRoute)
  if (!route?.ancestors.length) {
    return null
  }

  return (
    <Box component="nav" aria-label={messages.adminBreadcrumbs.label} className={styles.navigation}>
      <Box component="ol" role="list" className={styles.trail}>
        {[...route.ancestors, ...additionalAncestors].map(({ href, label }) => (
          <Box component="li" key={href} className={styles.item}>
            <Link href={href} variant="caption" underline="none" className={styles.link}>
              {label}
            </Link>
            <Box component="span" aria-hidden className={styles.separator}>
              <IconChevronRight size={12} />
            </Box>
          </Box>
        ))}
        <Box component="li" className={styles.currentItem}>
          <Typography
            component="span"
            aria-current="page"
            variant="caption"
            color="text.secondary"
            className={styles.currentLabel}
          >
            {adminBreadcrumbLabel(route, savedName)}
          </Typography>
        </Box>
      </Box>
    </Box>
  )
}
