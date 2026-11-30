'use client'

import { useState, type ReactNode } from 'react'
import {
  Box,
  Button,
  Drawer,
  ListItemButton,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'

import { WorkspaceIcon } from './EntityList/DirectoryParts'
import { AdminMessage } from './AdminMessage'
import { adminDestinations, adminHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

export function AdminShell({
  active,
  canSignOut,
  onSignedOut,
  children,
}: {
  active: string
  onSignedOut: () => void
  canSignOut: () => boolean
  children: ReactNode
}) {
  const theme = useTheme()
  const desktop = useMediaQuery(theme.breakpoints.up('md'))
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [error, setError] = useState('')
  async function logout() {
    if (!canSignOut()) {
      return
    }
    try {
      const response = await fetch('/api/admin/auth', { method: 'DELETE' })
      if (!response.ok) {
        throw new Error(messages.couldNotSignOut)
      }
      onSignedOut()
      window.location.assign('/admin')
    } catch {
      setError(messages.couldNotSignOut)
    }
  }

  const navigation = (
    <Stack component="nav" aria-label={messages.adminSections} spacing={2} sx={{ p: 2 }}>
      <Typography variant="subtitle1" fontWeight="bold">
        {messages.knutVandrarAdmin}
      </Typography>
      <Box>
        {adminDestinations.map(({ name, label }) => (
          <ListItemButton
            component="a"
            sx={{ minHeight: { xs: 'var(--admin-touch-target)', md: 0 }, py: 1, gap: 1 }}
            key={name}
            href={adminHref(name)}
            selected={name === active}
            aria-current={name === active ? 'location' : undefined}
          >
            <WorkspaceIcon resource={name} />
            {label}
          </ListItemButton>
        ))}
      </Box>
      <Button variant="outlined" onClick={() => void logout()}>
        {messages.signOut}
      </Button>
      {error && <AdminMessage message={error} severity="error" />}
    </Stack>
  )

  return (
    <Box
      sx={{
        flex: 1,
        display: { md: 'grid' },
        gridTemplateColumns: 'var(--admin-sidebar-width) minmax(0, 1fr)',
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
        <Box sx={{ position: 'sticky', top: 0, maxHeight: '100dvh', overflowY: 'auto' }}>
          {navigation}
        </Box>
      </Box>
      <Box sx={{ display: { md: 'none' }, bgcolor: 'background.paper', px: 2, py: 1 }}>
        <Button
          variant="outlined"
          aria-expanded={drawerOpen}
          onClick={() => {
            setDrawerOpen(true)
          }}
        >
          {messages.navigation}
        </Button>
        <Drawer
          open={drawerOpen && !desktop}
          onClose={() => {
            setDrawerOpen(false)
          }}
          slotProps={{
            paper: {
              sx: { width: 'var(--admin-sidebar-width)', maxWidth: '100vw' },
              'aria-label': messages.adminSections,
            },
          }}
        >
          {navigation}
          <Box sx={{ px: 2, pb: 2 }}>
            <Button
              variant="outlined"
              onClick={() => {
                setDrawerOpen(false)
              }}
            >
              {messages.closeNavigation}
            </Button>
          </Box>
        </Drawer>
      </Box>
      <Stack component="main" spacing={2} sx={{ minWidth: 0, p: { xs: 2, md: 3 } }}>
        {children}
      </Stack>
    </Box>
  )
}
