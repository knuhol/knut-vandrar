import { useState, type CSSProperties, type ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { IconChevronRight } from '@tabler/icons-react'

import { EntityIcon } from '../DirectoryParts/DirectoryParts'
import {
  LocalRelationshipCollection,
  relationshipNeedsSearch,
} from '../RelationshipCollection/RelationshipCollection'
import { RelationLink, type NamedRelation } from '../RelationshipLink'
import styles from './Relations.module.scss'
import type { Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { pluralCount } from '@/admin/plural'
import { adminColor } from '@/admin/palette'

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })

export function formatCountries(codes: string[]) {
  return codes.map((code) => (/^[a-z]{2}$/i.test(code) ? countryNames.of(code) : code)).join(', ')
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
      <Typography variant="listingMetadata" color="text.secondary" className={styles.empty}>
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
      className={styles.card}
      data-padded={padded || undefined}
      style={{ '--relation-accent': adminColor('entity', entity) } as CSSProperties}
    >
      <Box
        component="summary"
        aria-label={messages.directories.relationshipLabel
          .replace('{count}', text)
          .replace('{owner}', owner)}
        className={styles.summary}
      >
        {padded ? (
          <Typography component="div" variant="listingMetadata" className={styles.iconLine}>
            <EntityIcon entity={entity} />
          </Typography>
        ) : (
          <EntityIcon entity={entity} />
        )}
        <Stack component="span" className={styles.labels}>
          <Typography noWrap component="span" variant="listingMetadata" color="text.secondary">
            {labels.many}
          </Typography>
          <Typography noWrap component="span" variant="listingRelationship">
            {text}
          </Typography>
        </Stack>
        <Box component={IconChevronRight} aria-hidden size={15} className={styles.chevron} />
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
      className={styles.card}
      data-padded={padded || undefined}
      style={{ '--relation-accent': adminColor('entity', entity) } as CSSProperties}
    >
      <Typography variant="listingMetadata" color="text.secondary" className={styles.heading}>
        <EntityIcon entity={entity} />
        <Box component="span" className={styles.title}>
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
