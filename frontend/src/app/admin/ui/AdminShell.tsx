'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Box,
  Drawer,
  IconButton,
  ListItemButton,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { ExternalLink, LogOut, Menu, X } from 'lucide-react'

import { WorkspaceIcon } from './EntityList/DirectoryParts'
import {
  EnvironmentBadge,
  EnvironmentIndicator,
  resetEnvironmentPosition,
  type DeploymentEnvironment,
} from './EnvironmentIndicator'
import { AdminMessage } from './AdminMessage'
import { adminNavigation, adminHref, searchInputId } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

const labels = messages.adminNavigation
const drawerId = 'admin-navigation-drawer'
const itemSx = {
  minHeight: { xs: 'var(--admin-touch-target)', md: 38 },
  p: 0.75,
  gap: 1,
  borderRadius: 1,
} as const

export function AdminShell({
  active,
  environment,
  canSignOut,
  onSignedOut,
  children,
}: {
  active: string
  environment: DeploymentEnvironment
  onSignedOut: () => void
  canSignOut: () => boolean | Promise<boolean>
  children: ReactNode
}) {
  const theme = useTheme()
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [drawerOpen, setDrawerOpen] = useState(false)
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
        setDrawerOpen(false)
      } else if (field) {
        field.focus()
      } else {
        const nav = document.querySelector(drawerOpen ? '#' + drawerId : '[data-admin-sidebar]')
        nav?.querySelector<HTMLAnchorElement>('[data-admin-search]')?.click()
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        setDrawerOpen(false)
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

  const navigation = (mobile: boolean) => (
    <Box
      component="nav"
      aria-label={messages.adminSections}
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        pt: mobile ? 'env(safe-area-inset-top)' : 0,
      }}
    >
      <Stack
        component="header"
        spacing={0.75}
        sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider' }}
      >
        <Stack
          direction="row"
          sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}
        >
          <Typography variant="h6" component="p" fontWeight={700}>
            {messages.knutVandrarAdmin}
          </Typography>
          {mobile && (
            <IconButton
              aria-label={messages.closeNavigation}
              onClick={() => {
                setDrawerOpen(false)
              }}
              sx={{ minWidth: 'var(--admin-touch-target)', minHeight: 'var(--admin-touch-target)' }}
            >
              <X size={20} aria-hidden />
            </IconButton>
          )}
        </Stack>
        <ListItemButton
          component="a"
          href={adminHref('search')}
          data-admin-search
          aria-keyshortcuts="Meta+K Control+K"
          selected={active === 'search'}
          aria-current={active === 'search' ? 'location' : undefined}
          sx={itemSx}
        >
          <WorkspaceIcon resource="search" />
          <Typography component="span" variant="listingName" sx={{ flex: 1 }}>
            {labels.search}
          </Typography>
          <Typography component="kbd" color="text.secondary" variant="caption" aria-hidden>
            {labels.shortcut}
          </Typography>
        </ListItemButton>
      </Stack>
      <Stack
        spacing={1.75}
        sx={{
          flex: '1 1 0',
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehaviorY: 'contain',
          p: 1.5,
        }}
      >
        {adminNavigation.map(({ label, destinations }) => (
          <Box component="section" aria-label={label} key={label}>
            <Typography
              component="h2"
              variant="body2"
              color="text.secondary"
              sx={{ px: 0.75, mb: 0.25 }}
            >
              {label}
            </Typography>
            {destinations.map(({ name, label: destination }) => (
              <ListItemButton
                component="a"
                sx={itemSx}
                key={name}
                href={adminHref(name)}
                selected={name === active}
                aria-current={name === active ? 'location' : undefined}
              >
                <Box sx={{ display: 'grid', placeItems: 'center', flex: '0 0 32px' }}>
                  <WorkspaceIcon resource={name} />
                </Box>
                <Typography component="span" variant="listingName">
                  {destination}
                </Typography>
              </ListItemButton>
            ))}
          </Box>
        ))}
      </Stack>
      <Box component="footer" sx={{ borderTop: 1, borderColor: 'divider' }}>
        <Stack
          sx={{ px: 1.5, py: 0.75, pb: mobile ? 'max(6px, env(safe-area-inset-bottom))' : 0.75 }}
        >
          <ListItemButton component="a" href="/" target="_blank" rel="noopener" sx={itemSx}>
            <ExternalLink size={17} aria-hidden />
            {labels.publicWebsite}
          </ListItemButton>
          <ListItemButton component="button" onClick={() => void logout()} sx={itemSx}>
            <LogOut size={17} aria-hidden />
            {messages.signOut}
          </ListItemButton>
          {error && <AdminMessage message={error} severity="error" />}
        </Stack>
        {!mobile && <EnvironmentBadge environment={environment} />}
      </Box>
    </Box>
  )

  return (
    <Box
      sx={{
        flex: 1,
        display: { md: 'grid' },
        gridTemplateColumns: 'var(--admin-desktop-sidebar-width) minmax(0, 1fr)',
      }}
    >
      <Box
        sx={{
          display: { xs: 'none', md: 'block' },
          bgcolor: 'background.paper',
          borderRight: 1,
          borderColor: 'divider',
        }}
      >
        <Box data-admin-sidebar sx={{ position: 'sticky', top: 0, height: '100dvh' }}>
          {navigation(false)}
        </Box>
      </Box>
      <Stack
        component="header"
        direction="row"
        sx={{
          display: { md: 'none' },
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
            setDrawerOpen(true)
          }}
          sx={{
            minWidth: 'var(--admin-touch-target)',
            minHeight: 'var(--admin-touch-target)',
            borderRadius: 1,
            bgcolor: 'action.hover',
            boxShadow: 1,
            transition: theme.transitions.create(['background-color', 'box-shadow']),
            '&:active': { bgcolor: 'action.selected', boxShadow: 0 },
          }}
        >
          <Menu size={22} aria-hidden />
        </IconButton>
        <Typography variant="listingRelationship" fontWeight={500}>
          {messages.knutVandrarAdmin}
        </Typography>
      </Stack>
      <Drawer
        open={drawerOpen && !desktop}
        onClose={() => {
          setDrawerOpen(false)
        }}
        transitionDuration={reducedMotion ? 0 : undefined}
        slotProps={{
          paper: {
            sx: { width: 'var(--admin-sidebar-width)', maxWidth: '100vw' },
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
        {navigation(true)}
      </Drawer>
      <EnvironmentIndicator environment={environment} />
      <Stack
        component="main"
        spacing={2}
        sx={(theme) => ({
          minWidth: 0,
          p: { xs: 2, md: 3 },
          [theme.breakpoints.down('md')]: {
            '&:has(> [data-editor-workspace])': {
              px: 0,
              '& > :not([data-editor-workspace])': { mx: 2 },
            },
          },
        })}
      >
        {children}
      </Stack>
    </Box>
  )
}
