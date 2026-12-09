'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { Box, Link, Typography } from '@mui/material'
import { IconChevronRight } from '@tabler/icons-react'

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
    <Box
      component="nav"
      aria-label={messages.adminBreadcrumbs.label}
      sx={(theme) => ({
        '--admin-breadcrumb-height': theme.spacing(3.5),
        [theme.breakpoints.down('md')]: {
          '--admin-breadcrumb-height': 'var(--admin-touch-target)',
        },
        '@media (any-pointer: coarse)': {
          '--admin-breadcrumb-height': 'var(--admin-touch-target)',
        },
      })}
    >
      <Box
        component="ol"
        role="list"
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: 1,
          listStyle: 'none',
          m: 0,
          p: 0,
        }}
      >
        {[...route.ancestors, ...additionalAncestors].map(({ href, label }) => (
          <Box
            component="li"
            key={href}
            sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, maxWidth: '100%' }}
          >
            <Link
              href={href}
              variant="caption"
              underline="none"
              sx={(theme) => ({
                display: 'flex',
                alignItems: 'center',
                minHeight: 'var(--admin-breadcrumb-height)',
                py: 0.5,
                borderRadius: 1,
                overflowWrap: 'anywhere',
                [theme.breakpoints.down('md')]: { minWidth: 'var(--admin-touch-target)' },
                '@media (any-pointer: coarse)': { minWidth: 'var(--admin-touch-target)' },
                '@media (hover: hover)': { '&:hover': { textDecoration: 'underline' } },
              })}
            >
              {label}
            </Link>
            <Box
              component="span"
              aria-hidden
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: 'var(--admin-breadcrumb-height)',
                flexShrink: 0,
                color: 'text.secondary',
              }}
            >
              <IconChevronRight size={12} />
            </Box>
          </Box>
        ))}
        <Box component="li" sx={{ flex: '1 1 min-content', maxWidth: '100%' }}>
          <Typography
            component="span"
            aria-current="page"
            variant="caption"
            color="text.secondary"
            sx={{
              display: 'block',
              py: 'max(0px, calc((var(--admin-breadcrumb-height) - 1lh) / 2))',
              overflowWrap: 'break-word',
            }}
          >
            {adminBreadcrumbLabel(route, savedName)}
          </Typography>
        </Box>
      </Box>
    </Box>
  )
}
