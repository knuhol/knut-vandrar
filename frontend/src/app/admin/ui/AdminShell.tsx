'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Drawer, IconButton, Stack, useMediaQuery, useTheme } from '@mui/material'
import { IconMenu2 } from '@tabler/icons-react'

import { AdminBranding } from './AdminBranding'
import { AdminBreadcrumbProvider } from './AdminBreadcrumbs'
import type { ShortcutPlatform } from './ShortcutButton'
import { AdminNavigation } from './AdminNavigation'
import { adminShellSurface } from './adminShellSurface'
import {
  EnvironmentIndicator,
  resetEnvironmentPosition,
  type DeploymentEnvironment,
} from './EnvironmentIndicator'
import { searchInputId, type AdminRoute } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

const drawerId = 'admin-navigation-drawer'

export function AdminShell({
  route,
  environment,
  shortcutPlatform,
  canSignOut,
  onSignedOut,
  children,
}: {
  route: AdminRoute
  environment: DeploymentEnvironment
  shortcutPlatform?: ShortcutPlatform
  onSignedOut: () => void
  canSignOut: () => boolean | Promise<boolean>
  children: ReactNode
}) {
  const theme = useTheme()
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const routeKey = JSON.stringify(route)
  const [drawerRoute, setDrawerRoute] = useState<string>()
  const drawerOpen = drawerRoute === routeKey
  const [error, setError] = useState('')
  const focusSearchAfterClose = useRef(false)
  useEffect(() => {
    function openSearch(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() !== 'k' ||
        event.altKey ||
        event.shiftKey ||
        event.ctrlKey === event.metaKey ||
        event.repeat ||
        event.isComposing ||
        event.defaultPrevented ||
        document.querySelector(
          `[aria-modal="true"]:not(#${drawerId}), [role="listbox"], [role="menu"]`,
        )
      ) {
        return
      }
      event.preventDefault()
      const field = document.getElementById(searchInputId)
      if (field && drawerOpen) {
        focusSearchAfterClose.current = true
        setDrawerRoute(undefined)
      } else if (field) {
        field.focus()
      } else {
        const nav = document.querySelector(drawerOpen ? '#' + drawerId : '[data-admin-sidebar]')
        nav?.querySelector<HTMLAnchorElement>('[data-admin-search]')?.click()
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        setDrawerRoute(undefined)
      }
    }
    window.addEventListener('keydown', openSearch)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('keydown', openSearch)
      window.removeEventListener('pageshow', restore)
    }
  }, [drawerOpen])
  async function logout() {
    if (!(await canSignOut())) {
      return
    }
    try {
      const response = await fetch('/api/admin/auth', { method: 'DELETE' })
      if (!response.ok) {
        throw new Error(messages.couldNotSignOut)
      }
      resetEnvironmentPosition()
      onSignedOut()
      window.location.assign('/admin')
    } catch {
      setError(messages.couldNotSignOut)
    }
  }

  const active = route.workspace === 'resource' ? route.resource.name : route.workspace
  const navigationProps = {
    active,
    environment,
    error,
    shortcutPlatform,
    onSignOut: () => void logout(),
  }

  return (
    <Box
      sx={{
        flex: 1,
        display: { xs: 'flex', md: 'grid' },
        flexDirection: 'column',
        gridTemplateColumns: 'var(--admin-desktop-sidebar-width) minmax(0, 1fr)',
        '--admin-compact-header-height':
          'calc(max(6px, env(safe-area-inset-top)) + var(--admin-touch-target) + 7px)',
        '--admin-editor-sticky-top': { xs: 'var(--admin-compact-header-height)', md: '0px' },
        '&:has(main [data-section-index]) > [data-admin-compact-header]': {
          position: 'sticky',
          top: 0,
          zIndex: theme.zIndex.appBar + 1,
        },
      }}
    >
      <Box
        sx={{
          display: { xs: 'none', md: 'block' },
          ...adminShellSurface,
          borderRight: 1,
          borderColor: 'divider',
        }}
      >
        <Box
          data-admin-sidebar
          sx={{ ...adminShellSurface, position: 'sticky', top: 0, height: '100dvh' }}
        >
          <AdminNavigation {...navigationProps} />
        </Box>
      </Box>
      <Stack
        data-admin-compact-header
        component="header"
        direction="row"
        sx={{
          display: { md: 'none' },
          minHeight: 'var(--admin-compact-header-height)',
          boxSizing: 'border-box',
          alignItems: 'center',
          gap: 1,
          px: 1.5,
          pr: 9,
          pt: 'max(6px, env(safe-area-inset-top))',
          pb: 0.75,
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <IconButton
          aria-label={messages.navigation}
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          aria-controls={drawerOpen ? drawerId : undefined}
          onClick={() => {
            setDrawerRoute(routeKey)
          }}
          sx={{
            borderRadius: 1,
            bgcolor: 'action.hover',
            boxShadow: 1,
            transition: theme.transitions.create(['background-color', 'box-shadow']),
            '&:active': { bgcolor: 'action.selected', boxShadow: 0 },
          }}
        >
          <IconMenu2 size={22} aria-hidden />
        </IconButton>
        <AdminBranding surface="compact" />
      </Stack>
      <Drawer
        open={drawerOpen && !desktop}
        elevation={0}
        onClose={() => {
          setDrawerRoute(undefined)
        }}
        transitionDuration={reducedMotion ? 0 : undefined}
        slotProps={{
          paper: {
            sx: {
              ...adminShellSurface,
              width: 'var(--admin-sidebar-width)',
              maxWidth: '100vw',
              boxSizing: 'border-box',
              borderRight: 1,
              borderColor: 'divider',
            },
            'aria-label': messages.adminSections,
            id: drawerId,
          },
          transition: {
            onExited: () => {
              if (focusSearchAfterClose.current) {
                focusSearchAfterClose.current = false
                document.getElementById(searchInputId)?.focus()
              }
            },
          },
        }}
      >
        <AdminNavigation
          {...navigationProps}
          onClose={() => {
            setDrawerRoute(undefined)
          }}
        />
      </Drawer>
      <EnvironmentIndicator environment={environment} />
      <Stack
        component="main"
        spacing={2}
        useFlexGap
        sx={(theme) => ({
          minWidth: 0,
          display: 'flex',
          flex: 1,
          flexDirection: 'column',
          p: { xs: 2, md: 3 },
          [theme.breakpoints.down('md')]: {
            '&:has(> [data-admin-page]:not([hidden]) > [data-editor-workspace])': {
              px: 0,
              '&:has([data-section-index])': { pt: 0 },
              '& > :not([data-admin-page]), & > [data-admin-page] > :not([data-editor-workspace])':
                {
                  mx: 2,
                },
            },
          },
        })}
      >
        <AdminBreadcrumbProvider route={route}>{children}</AdminBreadcrumbProvider>
      </Stack>
    </Box>
  )
}
