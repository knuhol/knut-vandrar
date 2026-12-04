import { createContext, useContext, type ReactNode } from 'react'
import { Box, ButtonBase, Paper, Stack, Typography } from '@mui/material'
import { ChevronRight, Languages, Search, SlidersHorizontal } from 'lucide-react'

import { recordEntrySx } from '../listingPresentation'
import { entityIcons, resourceIdentity, type Identity } from '@/admin/entities'
import { adminColor } from '@/admin/palette'

import { replayIcons } from '@/hiking/replay'

const EntityDirectory = createContext(false)

export function EntityDirectoryPresentation({ children }: { children: ReactNode }) {
  return <EntityDirectory.Provider value>{children}</EntityDirectory.Provider>
}

export function EntityIcon({
  entity,
  accent = entity,
  size = 17,
}: {
  entity: Identity
  accent?: Identity
  size?: number
}) {
  return (
    <Box
      component={entityIcons[entity]}
      size={size}
      aria-hidden
      sx={{ color: adminColor('entity', accent), flexShrink: 0 }}
    />
  )
}

export function DirectoryRow({
  children,
  columns,
  relationshipColumns = false,
}: {
  children: ReactNode
  columns?: Record<string, string>
  relationshipColumns?: boolean
}) {
  const entityDirectory = useContext(EntityDirectory)
  return (
    <Paper
      component="li"
      data-directory-row
      variant={entityDirectory ? 'elevation' : 'outlined'}
      elevation={entityDirectory ? 1 : undefined}
      sx={{
        '--admin-relationship-width': '100%',
        position: 'relative',
        isolation: 'isolate',
        display: 'grid',
        gridTemplateColumns: columns ?? 'minmax(0,1fr)',
        '& > *': { minWidth: 0 },
        alignItems: 'center',
        alignContent: 'stretch',
        minHeight: (theme) => theme.spacing(8),
        boxSizing: 'border-box',
        gap: 0.75,
        ...(entityDirectory ? { p: 0.75 } : recordEntrySx(false)),
        ...(relationshipColumns && {
          '@container directory (min-width: 32rem)': {
            gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
            '& > :first-child, & > :nth-child(2):last-child': { gridColumn: '1 / -1' },
          },
          '@container directory (min-width: 52rem)': {
            gridTemplateColumns: 'minmax(0,1.8fr) repeat(2,minmax(0,1fr))',
            '& > :first-child': { gridColumn: 'auto' },
            '& > :nth-child(2):last-child': { gridColumn: '2 / -1' },
          },
        }),
        // Independent controls sit above the primary anchor's stretched hit area.
        '& :is(a, button, summary):not([data-primary-link])': { position: 'relative', zIndex: 2 },
      }}
    >
      {children}
    </Paper>
  )
}

export function DirectoryLink({
  href,
  children,
  primary = false,
  metadata,
  leading,
}: {
  href: string
  children: ReactNode
  primary?: boolean
  metadata?: string
  leading?: ReactNode
}) {
  const entityDirectory = useContext(EntityDirectory)
  return (
    <ButtonBase
      component="a"
      href={href}
      disableRipple={primary}
      data-primary-link={primary || undefined}
      sx={{
        ...(primary && {
          position: 'static',
          '&::after': { content: '""', position: 'absolute', inset: 0, zIndex: 1 },
        }),
        minWidth: 0,
        maxWidth: '100%',
        gap: 0.75,
        px: 0.75,
        py: 0.375,
        ...(!primary && { minHeight: { xs: 'var(--admin-touch-target)', md: 0 } }),
        textAlign: 'left',
        borderRadius: 1,
        justifyContent: 'start',
        width: primary ? 'fit-content' : '100%',
        bgcolor: primary ? undefined : 'color-mix(in srgb, currentColor 3%, transparent)',
        ...(!primary && { '@media (hover: hover)': { '&:hover': { bgcolor: 'action.hover' } } }),
      }}
    >
      {leading}
      <Typography
        component="span"
        variant={entityDirectory ? (primary ? 'listingName' : 'listingRelationship') : 'body1'}
        fontWeight={entityDirectory ? (primary ? 500 : 400) : undefined}
        title={!primary && typeof children === 'string' ? children : undefined}
        noWrap
        sx={{ flex: 1, minWidth: 0 }}
      >
        {children}
        {metadata && (
          <Typography
            component="span"
            variant={entityDirectory ? 'listingMetadata' : 'body2'}
            color="text.secondary"
            sx={{ ml: 0.75 }}
          >
            {' '}
            {metadata}
          </Typography>
        )}
      </Typography>
      <Box
        component={ChevronRight}
        aria-hidden
        size={15}
        sx={{ color: 'text.secondary', flexShrink: 0 }}
      />
    </ButtonBase>
  )
}

export function DirectoryRows({ children }: { children: ReactNode }) {
  const entityDirectory = useContext(EntityDirectory)
  return (
    <Stack
      component="ul"
      sx={{
        listStyle: 'none',
        p: 0,
        m: 0,
        ...(entityDirectory && { gap: { xs: 1, md: 0.5 } }),
        containerType: 'inline-size',
        containerName: 'directory',
      }}
    >
      {children}
    </Stack>
  )
}

export function DirectoryGroup({
  title,
  entity,
  children,
}: {
  title: string
  entity?: Identity
  children: ReactNode
}) {
  return (
    <Stack component="section" aria-label={title} spacing={0.75}>
      <Typography
        component="h2"
        variant="h6"
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
      >
        {entity && <EntityIcon entity={entity} size={21} />}
        {title}
      </Typography>
      <DirectoryRows>{children}</DirectoryRows>
    </Stack>
  )
}

export function WorkspaceIcon({ resource }: { resource: string }) {
  if (resource === 'dev-tools') {
    return <replayIcons.developer size={17} aria-hidden />
  }
  if (resource === 'search') {
    return <Search size={17} aria-hidden />
  }
  if (resource === 'translations') {
    return <Languages size={17} aria-hidden />
  }
  if (resource === 'translation-configurations') {
    return <SlidersHorizontal size={17} aria-hidden />
  }
  if (resource === 'locations') {
    return (
      <Stack direction="row" spacing={0.25}>
        <EntityIcon entity="trail" size={15} />
        <EntityIcon entity="hikingArea" size={15} />
      </Stack>
    )
  }
  const entity = resourceIdentity(resource)
  return entity ? <EntityIcon entity={entity} /> : null
}
