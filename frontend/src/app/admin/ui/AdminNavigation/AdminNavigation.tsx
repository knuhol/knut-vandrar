import { Box, IconButton, ListItemButton, Stack, Typography } from '@mui/material'
import { IconCompass, IconExternalLink, IconLogout, IconX } from '@tabler/icons-react'
import type { ReactNode } from 'react'

import { AdminBranding } from '../AdminBranding/AdminBranding'
import { useShortcutHint, type ShortcutPlatform } from '../ShortcutButton/ShortcutButton'
import { AdminMessage } from '../AdminMessage/AdminMessage'
import { WorkspaceIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import {
  EnvironmentBadge,
  type DeploymentEnvironment,
} from '../EnvironmentIndicator/EnvironmentIndicator'
import styles from './AdminNavigation.module.scss'
import { adminHref, adminNavigation } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

const labels = messages.adminNavigation

function NavigationIcon({ children }: { children: ReactNode }) {
  return <Box className={styles.iconSlot}>{children}</Box>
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
      className={styles.navigation}
      data-drawer={Boolean(onClose) || undefined}
    >
      <Stack
        component="header"
        className={styles.header}
        data-drawer={Boolean(onClose) || undefined}
      >
        {onClose && (
          <IconButton
            aria-label={messages.closeNavigation}
            onClick={onClose}
            className={styles.closeButton}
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
          className={styles.search}
        >
          <NavigationIcon>
            <WorkspaceIcon resource="search" />
          </NavigationIcon>
          <Typography component="span" variant="listingRelationship" className={styles.searchLabel}>
            {labels.search}
          </Typography>
          <Typography
            component="kbd"
            color="text.secondary"
            variant="caption"
            aria-hidden
            className={styles.shortcut}
          >
            {platform === 'mac' ? labels.shortcut : labels.shortcutControl}
          </Typography>
        </ListItemButton>
      </Stack>
      <Stack spacing={1.75} className={styles.groups}>
        {adminNavigation.map(({ label, destinations }) => (
          <Box component="section" aria-label={label} key={label}>
            <Typography
              component="h2"
              variant="body2"
              color="text.secondary"
              className={styles.groupLabel}
            >
              {label}
            </Typography>
            {destinations
              .filter((item) => !('localOnly' in item) || environment === 'local')
              .map(({ name, label: destination }) => (
                <ListItemButton
                  component="a"
                  data-developer={name === 'dev-tools' || undefined}
                  className={styles.destination}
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
      <Box component="footer" className={styles.footer}>
        <Stack className={styles.footerLinks} data-drawer={Boolean(onClose) || undefined}>
          <ListItemButton component="a" href={adminHref('field')} className={styles.destination}>
            <NavigationIcon>
              <IconCompass size={17} aria-hidden />
            </NavigationIcon>
            <Typography component="span" variant="listingRelationship">
              {messages.field.title}
            </Typography>
          </ListItemButton>
          <ListItemButton
            component="a"
            href="/"
            target="_blank"
            rel="noopener"
            className={styles.destination}
          >
            <NavigationIcon>
              <IconExternalLink size={17} aria-hidden />
            </NavigationIcon>
            <Typography component="span" variant="listingRelationship">
              {labels.publicWebsite}
            </Typography>
          </ListItemButton>
          <ListItemButton component="button" onClick={onSignOut} className={styles.destination}>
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
