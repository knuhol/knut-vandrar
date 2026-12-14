'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Drawer, IconButton, Stack, useMediaQuery, useTheme } from '@mui/material'
import { IconMenu2 } from '@tabler/icons-react'

import { AdminBranding } from '../AdminBranding/AdminBranding'
import { AdminBreadcrumbProvider } from '../AdminBreadcrumbs/AdminBreadcrumbs'
import type { ShortcutPlatform } from '../ShortcutButton/ShortcutButton'
import { AdminNavigation } from '../AdminNavigation/AdminNavigation'

import {
  EnvironmentIndicator,
  resetEnvironmentPosition,
  type DeploymentEnvironment,
} from '../EnvironmentIndicator/EnvironmentIndicator'
import styles from './AdminShell.module.scss'
import { SEARCH_INPUT_ID, type AdminRoute } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

const DRAWER_ID = 'admin-navigation-drawer'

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
          `[aria-modal="true"]:not(#${DRAWER_ID}), [role="listbox"], [role="menu"]`,
        )
      ) {
        return
      }
      event.preventDefault()
      const field = document.getElementById(SEARCH_INPUT_ID)
      if (field && drawerOpen) {
        focusSearchAfterClose.current = true
        setDrawerRoute(undefined)
      } else if (field) {
        field.focus()
      } else {
        const nav = document.querySelector(drawerOpen ? '#' + DRAWER_ID : '[data-admin-sidebar]')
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
    <Box className={styles.shell}>
      <Box className={styles.sidebar}>
        <Box data-admin-sidebar className={styles.sidebarContent}>
          <AdminNavigation {...navigationProps} />
        </Box>
      </Box>
      <Stack
        data-admin-compact-header
        component="header"
        direction="row"
        className={styles.compactHeader}
      >
        <IconButton
          aria-label={messages.navigation}
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          aria-controls={drawerOpen ? DRAWER_ID : undefined}
          onClick={() => {
            setDrawerRoute(routeKey)
          }}
          className={styles.menuButton}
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
            className: styles.drawerPaper,
            'aria-label': messages.adminSections,
            id: DRAWER_ID,
          },
          transition: {
            onExited: () => {
              if (focusSearchAfterClose.current) {
                focusSearchAfterClose.current = false
                document.getElementById(SEARCH_INPUT_ID)?.focus()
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
      <Stack component="main" spacing={2} useFlexGap className={styles.main}>
        <AdminBreadcrumbProvider route={route}>{children}</AdminBreadcrumbProvider>
      </Stack>
    </Box>
  )
}
