import { useState, type ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { IconChevronRight } from '@tabler/icons-react'

import { EntityIcon } from './DirectoryParts'
import { LocalRelationshipCollection, relationshipNeedsSearch } from './RelationshipCollection'
import { RelationLink, type NamedRelation } from './RelationshipLink'
import { entityTint, type Identity } from '@/admin/entities'
import type { Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { pluralCount } from '@/admin/plural'
import { adminColor } from '@/admin/palette'

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })

export function formatCountries(codes: string[]) {
  return codes.map((code) => (/^[a-z]{2}$/i.test(code) ? countryNames.of(code) : code)).join(', ')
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
    alignSelf: 'start',
    boxSizing: 'border-box',
    minHeight: { xs: 72, md: 0 },
  }
}

export function RelationshipDisclosure({
  entity,
  count,
  owner,
  padded = false,
  single,
  children,
}: {
  entity: Relation['entity']
  count: number
  owner: string
  padded?: boolean
  single?: ReactNode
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
  if (count === 1) {
    return (
      <RelationshipCard entity={entity} padded={padded} heading={labels.one}>
        {single ?? children}
      </RelationshipCard>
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
          component={IconChevronRight}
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
  renderLink,
  hasActions,
}: {
  padded?: boolean
  links: NamedRelation[]
  renderLink?: (link: NamedRelation) => ReactNode
  hasActions?: boolean
}) {
  const first = links.at(0)
  if (!first) {
    return null
  }
  const label = messages.directories.linked[first.entity]
  const heading = links.length === 1 ? label.one : label.many
  return (
    <RelationshipCard
      entity={first.entity}
      padded={padded}
      heading={
        relationshipNeedsSearch(links.length) ? `${heading} · ${String(links.length)}` : heading
      }
    >
      <LocalRelationshipCollection links={links} renderLink={renderLink} hasActions={hasActions} />
    </RelationshipCard>
  )
}

function RelationshipCard({
  entity,
  padded,
  heading,
  children,
}: {
  entity: NamedRelation['entity']
  padded: boolean
  heading: string
  children: ReactNode
}) {
  return (
    <Stack
      spacing={0.25}
      sx={{
        ...panelSurface(entity),
        ...(padded && { py: 0.75 }),
        justifyContent: 'center',
      }}
    >
      <Typography
        variant="listingMetadata"
        color="text.secondary"
        sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.75 }}
      >
        <EntityIcon entity={entity} />
        <Box
          component="span"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {heading}
        </Box>
      </Typography>
      {children}
    </Stack>
  )
}

export function HikeTracks({ links }: { links: Relation[] }) {
  const tracks = Map.groupBy(links, (link) => link.id)
  return (
    <RelationshipPanel
      links={Array.from(tracks.values(), ([link]) => link)}
      renderLink={(link) => {
        const roles = tracks.get(link.id) ?? []
        const selected = roles.some((entry) => entry.role === 'selected')
        const caption = selected && tracks.size > 1 ? messages.directories.selected : undefined
        return <RelationLink link={link} metadata={caption} />
      }}
    />
  )
}
