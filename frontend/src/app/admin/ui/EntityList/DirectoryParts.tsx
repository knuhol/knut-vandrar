import type { ReactNode } from 'react'
import { Box, ButtonBase, Stack, Typography } from '@mui/material'
import { ChevronRight } from 'lucide-react'

import { entityIcons, resourceIdentity, type Identity } from '@/admin/entities'
import { adminColor } from '@/admin/palette'

export function EntityIcon({ entity, size = 17 }: { entity: Identity; size?: number }) {
  return (
    <Box
      component={entityIcons[entity]}
      size={size}
      aria-hidden
      sx={{ color: adminColor('entity', entity), flexShrink: 0 }}
    />
  )
}

export function DirectoryLink({
  href,
  children,
  entity,
  primary = false,
}: {
  href: string
  children: ReactNode
  entity?: Identity
  primary?: boolean
}) {
  return (
    <ButtonBase
      component="a"
      href={href}
      sx={{
        minWidth: 0,
        maxWidth: '100%',
        gap: 0.75,
        px: 0.75,
        py: 0.375,
        textAlign: 'left',
        borderRadius: 1,
        justifyContent: 'start',
        width: primary ? 'fit-content' : '100%',
        bgcolor: primary ? undefined : 'color-mix(in srgb, currentColor 3%, transparent)',
        '@media (hover: hover)': { '&:hover': { bgcolor: 'action.hover' } },
      }}
    >
      {entity && <EntityIcon entity={entity} size={primary ? 18 : 15} />}
      <Typography
        component="span"
        variant={primary ? 'subtitle1' : 'body2'}
        fontWeight={primary ? 500 : 400}
        sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
      >
        {children}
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

export function DirectoryGroup({
  title,
  entity,
  children,
}: {
  title: string
  entity: Identity
  children: ReactNode
}) {
  return (
    <Stack component="section" aria-label={title} spacing={0.75}>
      <Typography
        component="h2"
        variant="h6"
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
      >
        <EntityIcon entity={entity} size={21} />
        {title}
      </Typography>
      <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0, gap: 0.5 }}>
        {children}
      </Stack>
    </Stack>
  )
}

export function WorkspaceIcon({ resource }: { resource: string }) {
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
