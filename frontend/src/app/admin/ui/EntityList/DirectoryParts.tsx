import { createContext, useContext, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { Box, ButtonBase, Paper, Stack, Typography } from '@mui/material'
import {
  IconChevronRight,
  IconLanguage,
  IconSearch,
  IconAdjustmentsHorizontal,
} from '@tabler/icons-react'
import { orderedRowHeight, orderedRowSx } from '../OrderedRows'

import { recordEntrySx } from '../listingPresentation'
import { entityIcons, resourceIdentity, type Identity } from '@/admin/entities'
import {
  adminColor,
  adminRaisedSurface,
  adminTranslucentRow,
  unsavedSurface,
} from '@/admin/palette'

import { replayIcons } from '@/hiking/replay'

const EntityDirectory = createContext(false)

export function EntityDirectoryPresentation({ children }: { children: ReactNode }) {
  return <EntityDirectory.Provider value>{children}</EntityDirectory.Provider>
}

export function useRelationshipTypography() {
  return useContext(EntityDirectory) ? 'listingRelationship' : 'body1'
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
  reorderable,
  currentMatch,
  dirty,
  ...rowEvents
}: {
  children: ReactNode
  columns?: Record<string, string>
  relationshipColumns?: boolean
  reorderable?: 'listing' | 'editor'
  currentMatch?: boolean
  dirty?: boolean
} & Pick<ComponentPropsWithoutRef<'li'>, 'onDragStart' | 'onDragEnd' | 'style'>) {
  const entityDirectory = useContext(EntityDirectory)
  return (
    <Paper
      component="li"
      data-directory-row
      data-order-row={reorderable || undefined}
      data-unsaved={dirty || undefined}
      {...rowEvents}
      variant={reorderable || entityDirectory ? 'elevation' : 'outlined'}
      elevation={reorderable ? 0 : entityDirectory ? 1 : undefined}
      sx={{
        '--admin-relationship-width': '100%',
        '--admin-directory-row-inset': (theme) => theme.spacing(1.5),
        position: 'relative',
        isolation: 'isolate',
        display: 'grid',
        gridTemplateColumns: columns ?? 'minmax(0,1fr)',
        '& > *': { minWidth: 0 },
        alignItems: 'center',
        alignContent: 'stretch',
        minHeight: (theme) => (reorderable ? `${String(orderedRowHeight)}px` : theme.spacing(8)),
        boxSizing: 'border-box',
        gap: 0.75,
        ...(entityDirectory ? { p: 0.75 } : recordEntrySx(false)),
        ...(relationshipColumns && {
          '@container directory (min-width: 32rem)': {
            gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
            '--admin-directory-first-relation': '1',
            '--admin-directory-second-relation': '2',
            '& > :first-child': { gridColumn: '1 / -1' },
          },
          '@container directory (min-width: 52rem)': {
            gridTemplateColumns: 'minmax(0,1.8fr) repeat(2,minmax(0,1fr))',
            '--admin-directory-first-relation': '2',
            '--admin-directory-second-relation': '3',
            '& > :first-child': { gridColumn: '1' },
          },
        }),
        ...(reorderable && {
          ...orderedRowSx,
          gap: 1,
          paddingInlineStart: reorderable === 'editor' ? 1.5 : 0.75,
          paddingInlineEnd: reorderable === 'editor' ? 1 : 1.25,
          py: 0,
          bgcolor: reorderable === 'editor' ? adminTranslucentRow : adminRaisedSurface,
          ...(dirty && {
            bgcolor: unsavedSurface,
            boxShadow: `inset 2px 0 ${adminColor('persistence', 'unsaved')}`,
          }),
          ...(currentMatch && {
            outline: '1px solid',
            outlineColor: 'primary.main',
            outlineOffset: '-1px',
          }),
        }),
        // Independent controls sit above the primary anchor's stretched hit area.
        '& :is(a, button, summary):not([data-primary-link])': { position: 'relative', zIndex: 2 },
      }}
    >
      {children}
    </Paper>
  )
}

export function DirectoryRelationship({
  column,
  children,
}: {
  column: 'first' | 'second'
  children: ReactNode
}) {
  return <Box sx={{ gridColumn: `var(--admin-directory-${column}-relation, 1)` }}>{children}</Box>
}

export function DirectoryLink({
  href,
  children,
  primary = false,
  metadata,
  leading,
  chevron = 'inline',
}: {
  href: string
  children: ReactNode
  primary?: boolean
  metadata?: string
  leading?: ReactNode
  chevron?: 'inline' | 'row-end'
}) {
  const entityDirectory = useContext(EntityDirectory)
  const relationshipTypography = useRelationshipTypography()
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
        variant={primary && entityDirectory ? 'listingName' : relationshipTypography}
        fontWeight={entityDirectory ? (primary ? 500 : 400) : undefined}
        title={
          !primary && typeof children === 'string'
            ? [children, metadata].filter(Boolean).join(' · ')
            : undefined
        }
        noWrap
        sx={{ flex: 1, minWidth: 0, ...(metadata && { display: 'flex', alignItems: 'baseline' }) }}
      >
        {metadata ? (
          <>
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {children}
            </Box>
            <Typography
              component="span"
              variant={entityDirectory ? 'listingMetadata' : 'body2'}
              color="text.secondary"
              sx={{ ml: 0.75, flexShrink: 0 }}
            >
              {' '}
              {metadata}
            </Typography>
          </>
        ) : (
          children
        )}
      </Typography>
      <Box
        component={IconChevronRight}
        aria-hidden
        size={15}
        sx={{
          color: 'text.secondary',
          flexShrink: 0,
          ...(chevron === 'row-end' && {
            position: 'absolute',
            insetInlineEnd: 'var(--admin-directory-row-inset)',
            top: '50%',
            transform: 'translateY(-50%)',
          }),
        }}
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
    return <IconSearch size={17} aria-hidden />
  }
  if (resource === 'translations') {
    return <IconLanguage size={17} aria-hidden />
  }
  if (resource === 'translation-configurations') {
    return <IconAdjustmentsHorizontal size={17} aria-hidden />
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
