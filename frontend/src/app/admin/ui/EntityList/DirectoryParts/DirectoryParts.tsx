import {
  createContext,
  useContext,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Box, ButtonBase, Paper, Stack, Typography } from '@mui/material'
import {
  IconChevronRight,
  IconKey,
  IconLanguage,
  IconSearch,
  IconAdjustmentsHorizontal,
} from '@tabler/icons-react'
import styles from './DirectoryParts.module.scss'

import { entityIcons, resourceIdentity, type Identity } from '@/admin/entities'
import { adminColor } from '@/admin/palette'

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
      className={styles.entityIcon}
      style={{ '--icon-accent': adminColor('entity', accent) } as CSSProperties}
    />
  )
}

export function DirectoryRow({
  children,
  columns,
  layout,
  relationshipColumns = false,
  reorderable,
  currentMatch,
  dirty,
  ...rowEvents
}: {
  children: ReactNode
  columns?: string
  layout?: 'page' | 'search'
  relationshipColumns?: boolean
  reorderable?: 'listing' | 'editor'
  currentMatch?: boolean
  dirty?: boolean
} & Pick<ComponentPropsWithoutRef<'li'>, 'onDragStart' | 'onDragEnd' | 'style'>) {
  const entityDirectory = useContext(EntityDirectory)

  let rowElevation
  if (reorderable) {
    rowElevation = 0
  } else if (entityDirectory) {
    rowElevation = 1
  }

  return (
    <Paper
      component="li"
      data-directory-row
      data-order-row={reorderable || undefined}
      data-unsaved={dirty || undefined}
      {...rowEvents}
      variant={reorderable || entityDirectory ? 'elevation' : 'outlined'}
      elevation={rowElevation}
      className={styles.row}
      data-listing={entityDirectory || undefined}
      data-layout={layout}
      data-relationships={relationshipColumns || undefined}
      data-current-match={currentMatch || undefined}
      style={{
        ...rowEvents.style,
        ...(columns && { '--admin-directory-columns': columns }),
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
  return (
    <Box className={column === 'first' ? styles.firstRelationship : styles.secondRelationship}>
      {children}
    </Box>
  )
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

  let linkVariant
  if (entityDirectory) {
    if (primary) {
      linkVariant = 'primary'
    } else {
      linkVariant = 'relationship'
    }
  }

  return (
    <ButtonBase
      component="a"
      href={href}
      disableRipple={primary}
      data-primary-link={primary || undefined}
      className={styles.link}
    >
      {leading}
      <Typography
        component="span"
        variant={primary && entityDirectory ? 'listingName' : relationshipTypography}
        data-name-weight={linkVariant}
        title={
          !primary && typeof children === 'string'
            ? [children, metadata].filter(Boolean).join(' · ')
            : undefined
        }
        noWrap
        className={styles.linkLabel}
        data-with-metadata={Boolean(metadata) || undefined}
      >
        {metadata ? (
          <>
            <Box component="span" className={styles.linkName}>
              {children}
            </Box>
            <Typography
              component="span"
              variant={entityDirectory ? 'listingMetadata' : 'body2'}
              color="text.secondary"
              className={styles.metadata}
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
        className={styles.chevron}
        data-position={chevron}
      />
    </ButtonBase>
  )
}

export function DirectoryRows({ children }: { children: ReactNode }) {
  const entityDirectory = useContext(EntityDirectory)
  return (
    <Stack component="ul" className={styles.rows} data-listing={entityDirectory || undefined}>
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
    <Stack component="section" aria-label={title} className={styles.group}>
      <Typography component="h2" variant="h6" className={styles.groupHeading}>
        {entity && <EntityIcon entity={entity} size={21} />}
        {title}
      </Typography>
      <DirectoryRows>{children}</DirectoryRows>
    </Stack>
  )
}

export function WorkspaceIcon({ resource }: { resource: string }) {
  if (resource === 'api-access') {
    return <IconKey size={17} aria-hidden />
  }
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
