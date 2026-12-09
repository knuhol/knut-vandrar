import { Box, IconButton, ListItemButton, Stack, Typography } from '@mui/material'
import { IconCompass, IconExternalLink, IconLogout, IconX } from '@tabler/icons-react'
import type { ReactNode } from 'react'

import { AdminBranding } from './AdminBranding'
import { useShortcutHint, type ShortcutPlatform } from './ShortcutButton'
import { AdminMessage } from './AdminMessage'
import { WorkspaceIcon } from './EntityList/DirectoryParts'
import { EnvironmentBadge, type DeploymentEnvironment } from './EnvironmentIndicator'
import { adminHref, adminNavigation } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

const labels = messages.adminNavigation
const itemSx = {
  minHeight: 'var(--admin-touch-target)',
  minWidth: 0,
  p: 0.75,
  gap: 1,
  borderRadius: 1,
  '--admin-nav-accent': 'var(--mui-palette-primary-main)',
  borderInlineStart: '2px solid transparent',
  '&.Mui-selected': {
    bgcolor: 'color-mix(in srgb, var(--admin-nav-accent) 12%, transparent)',
    color: 'var(--admin-nav-accent)',
    borderInlineStartColor: 'var(--admin-nav-accent)',
  },
} as const

function NavigationIcon({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'grid', placeItems: 'center', flex: '0 0 32px' }}>{children}</Box>
}

export function AdminNavigation({
  active,
  environment,
  shortcutPlatform,
  onClose,
  onSignOut,
  error,
}: {
  active: string
  environment: DeploymentEnvironment
  shortcutPlatform?: ShortcutPlatform
  onClose?: () => void
  onSignOut: () => void
  error?: string
}) {
  const platform = useShortcutHint(shortcutPlatform)
  return (
    <Box
      component="nav"
      aria-label={messages.adminSections}
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        pt: onClose ? 'env(safe-area-inset-top)' : 0,
      }}
    >
      <Stack
        component="header"
        gap={1.5}
        sx={{ position: 'relative', p: 1.5, pt: onClose ? 6 : 2.5 }}
      >
        {onClose && (
          <IconButton
            aria-label={messages.closeNavigation}
            onClick={onClose}
            sx={{ position: 'absolute', top: 0.5, insetInlineEnd: 0.5 }}
          >
            <IconX size={20} aria-hidden />
          </IconButton>
        )}
        <AdminBranding surface="navigation" />
        <ListItemButton
          component="a"
          href={adminHref('search')}
          data-admin-search
          aria-keyshortcuts="Meta+K Control+K"
          selected={active === 'search'}
          aria-current={active === 'search' ? 'location' : undefined}
          sx={{
            ...itemSx,
            paddingInlineEnd: 1.75,
            border: 1,
            borderColor: 'divider',
            borderInlineStartWidth: 2,
          }}
        >
          <NavigationIcon>
            <WorkspaceIcon resource="search" />
          </NavigationIcon>
          <Typography component="span" variant="listingRelationship" sx={{ flex: 1 }}>
            {labels.search}
          </Typography>
          <Typography
            component="kbd"
            color="text.secondary"
            variant="caption"
            aria-hidden
            sx={{ minWidth: '7ch', textAlign: 'end', whiteSpace: 'nowrap' }}
          >
            {platform === 'mac' ? labels.shortcut : labels.shortcutControl}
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
            {destinations
              .filter((item) => !('localOnly' in item) || environment === 'local')
              .map(({ name, label: destination }) => (
                <ListItemButton
                  component="a"
                  data-developer={name === 'dev-tools' || undefined}
                  sx={
                    name === 'dev-tools'
                      ? {
                          ...itemSx,
                          color: 'var(--developer-accent)',
                        }
                      : itemSx
                  }
                  key={name}
                  href={adminHref(name)}
                  selected={name === active}
                  aria-current={name === active ? 'location' : undefined}
                >
                  <NavigationIcon>
                    <WorkspaceIcon resource={name} />
                  </NavigationIcon>
                  <Typography component="span" variant="listingName">
                    {destination}
                  </Typography>
                </ListItemButton>
              ))}
          </Box>
        ))}
      </Stack>
      <Box
        component="footer"
        sx={{
          borderTop: 1,
          borderColor: 'divider',
          bgcolor:
            'color-mix(in srgb, var(--admin-shell-surface), var(--mui-palette-background-default) 30%)',
        }}
      >
        <Stack
          sx={{ px: 1.5, py: 0.75, pb: onClose ? 'max(6px, env(safe-area-inset-bottom))' : 0.75 }}
        >
          <ListItemButton component="a" href={adminHref('field')} sx={itemSx}>
            <NavigationIcon>
              <IconCompass size={17} aria-hidden />
            </NavigationIcon>
            <Typography component="span" variant="listingRelationship">
              {messages.field.title}
            </Typography>
          </ListItemButton>
          <ListItemButton component="a" href="/" target="_blank" rel="noopener" sx={itemSx}>
            <NavigationIcon>
              <IconExternalLink size={17} aria-hidden />
            </NavigationIcon>
            <Typography component="span" variant="listingRelationship">
              {labels.publicWebsite}
            </Typography>
          </ListItemButton>
          <ListItemButton component="button" onClick={onSignOut} sx={itemSx}>
            <NavigationIcon>
              <IconLogout size={17} aria-hidden />
            </NavigationIcon>
            <Typography component="span" variant="listingRelationship">
              {messages.signOut}
            </Typography>
          </ListItemButton>
          {error && <AdminMessage message={error} severity="error" />}
        </Stack>
        {!onClose && <EnvironmentBadge environment={environment} />}
      </Box>
    </Box>
  )
}
