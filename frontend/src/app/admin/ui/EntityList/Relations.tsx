import { useState, type ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { ChevronRight } from 'lucide-react'

import { DirectoryLink, EntityIcon } from './DirectoryParts'
import { entityTint, type Identity } from '@/admin/entities'
import type { Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { pluralCount } from '@/admin/plural'
import { adminColor } from '@/admin/palette'
import { entityHref } from '@/admin/routes'

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })

export function formatCountries(codes: string[]) {
  return codes.map((code) => (/^[a-z]{2}$/i.test(code) ? countryNames.of(code) : code)).join(', ')
}

export type NamedRelation = {
  id: string
  entity: keyof typeof messages.directories.linked
  name: string | null
  hike_id?: string | null
  href?: string
}

export function RelationLink({ link, metadata }: { link: NamedRelation; metadata?: string }) {
  return (
    <DirectoryLink href={link.href ?? entityHref(link)} metadata={metadata}>
      {link.name || messages.entityList.untitled}
    </DirectoryLink>
  )
}

function panelSurface(entity: Identity) {
  return {
    bgcolor: entityTint(entity),
    borderInlineStart: `2px solid ${adminColor('entity', entity)}`,
    borderRadius: 1,
    px: 0.5,
    py: 0.25,
    width: { xs: '100%', sm: 'var(--admin-relationship-width)' },
    maxWidth: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    minHeight: { xs: 72, md: 0 },
  }
}

export function RelationshipDisclosure({
  entity,
  count,
  owner,
  padded = false,
  children,
}: {
  entity: Relation['entity']
  count: number
  owner: string
  padded?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const labels = messages.directories.linked[entity]
  const text = pluralCount(count, {
    one: `{count} ${labels.singular}`,
    other: `{count} ${labels.plural}`,
  })
  if (!count) {
    return (
      <Typography variant="listingMetadata" color="text.secondary" sx={{ px: 1 }}>
        {text}
      </Typography>
    )
  }
  return (
    <Box
      component="details"
      onToggle={(event) => {
        setOpen(event.currentTarget.open)
      }}
      sx={{
        ...panelSurface(entity),
        ...(padded && { py: 0.75 }),
        '&[open] > summary > svg:last-child': { transform: 'rotate(90deg)' },
      }}
    >
      <Box
        component="summary"
        aria-label={messages.directories.relationshipLabel
          .replace('{count}', text)
          .replace('{owner}', owner)}
        sx={{
          display: 'flex',
          alignItems: padded ? 'flex-start' : 'center',
          gap: 0.75,
          px: 0.75,
          py: 0.25,
          boxSizing: 'border-box',
          minHeight: padded ? { xs: 58, md: 44 } : { xs: 68, md: 0 },
          borderRadius: 1,
          cursor: 'pointer',
          listStyle: 'none',
          '&::-webkit-details-marker': { display: 'none' },
          '@media (hover: hover)': { '&:hover': { bgcolor: 'action.hover' } },
        }}
      >
        {padded ? (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              typography: 'listingMetadata',
              height: '1lh',
            }}
          >
            <EntityIcon entity={entity} />
          </Box>
        ) : (
          <EntityIcon entity={entity} />
        )}
        <Stack component="span" sx={{ flex: 1, minWidth: 0 }}>
          <Typography noWrap component="span" variant="listingMetadata" color="text.secondary">
            {labels.many}
          </Typography>
          <Typography noWrap component="span" variant="listingRelationship">
            {text}
          </Typography>
        </Stack>
        <Box
          component={ChevronRight}
          aria-hidden
          size={15}
          sx={{ color: 'text.secondary', flexShrink: 0, ...(padded && { alignSelf: 'center' }) }}
        />
      </Box>
      {open && children}
    </Box>
  )
}

export function RelationshipPanel({
  padded = false,
  links,
  children,
}: {
  padded?: boolean
  links: NamedRelation[]
  children?: ReactNode
}) {
  const first = links.at(0)
  if (!first) {
    return null
  }
  const label = messages.directories.linked[first.entity]
  return (
    <Stack
      spacing={0.25}
      sx={{
        ...panelSurface(first.entity),
        ...(padded && { py: 0.75 }),
        alignSelf: 'stretch',
        justifyContent: 'center',
      }}
    >
      <Typography
        variant="listingMetadata"
        color="text.secondary"
        sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.75 }}
      >
        <EntityIcon entity={first.entity} />
        <Box
          component="span"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {links.length === 1 ? label.one : label.many}
        </Box>
      </Typography>
      {children ?? links.map((link) => <RelationLink key={link.id} link={link} />)}
    </Stack>
  )
}

export function HikeTracks({ links }: { links: Relation[] }) {
  const tracks = Map.groupBy(links, (link) => link.id)
  return (
    <RelationshipPanel links={Array.from(tracks.values(), ([link]) => link)}>
      {Array.from(tracks.values(), (roles) => {
        const [link] = roles
        const selected = roles.some((entry) => entry.role === 'selected')
        const progress = roles.some((entry) => entry.role === 'stages')
        let caption
        if (selected && tracks.size > 1) {
          caption = messages.directories.selected
        } else if (!selected && progress) {
          caption = messages.directories.stageProgress
        }
        return <RelationLink key={link.id} link={link} metadata={caption} />
      })}
    </RelationshipPanel>
  )
}
