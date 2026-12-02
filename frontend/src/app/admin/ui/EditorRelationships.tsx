import { useCallback } from 'react'
import { Stack, Typography } from '@mui/material'
import { useEditorRead } from './useEditorRead'
import { ReadError } from './ReadError'

import { type Location } from './EntityList/DirectoryRead'
import { DirectoryLink } from './EntityList/DirectoryParts'
import { HikeRelationships } from './EntityList/Hikes'
import { RegionRelationships } from './EntityList/Regions'
import { collectionLinks } from './EntityList/CollectionDirectory'
import { RelationshipPanel } from './EntityList/Relations'
import { LocationDisclosures } from './Locations/LocationRow'
import { entityHref, isHikeChild } from '@/admin/routes'
import { api } from '@/admin/client'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { text, type Json } from '@/admin/resources'

export function EditorRelationships({
  compact = false,
  withinHeading = false,
  resource,
  saved,
}: {
  compact?: boolean
  withinHeading?: boolean
  resource: string
  saved: Record<string, Json>
}) {
  const child = isHikeChild(resource)
  const ownerKey = child ? 'hike_id' : 'id'
  const entityId = text(saved[ownerKey])
  const path = child ? 'hikes' : resource === 'locations' ? 'locations/directory' : resource
  // A new saved snapshot may change relationships even when the entity ID stays the same.
  const read = useCallback(
    async (signal: AbortSignal) => {
      const result = await api(
        'admin-listings/' +
          path +
          '?limit=1&entity_id=' +
          encodeURIComponent(text(saved[ownerKey])),
        'GET',
        undefined,
        signal,
      )
      return (result as unknown as { items?: (AdminListItem | Location)[] }).items?.[0]
    },
    [path, saved, ownerKey],
  )
  const supported =
    child || ['hikes', 'locations', 'regions', 'track-collections'].includes(resource)
  const { data: row, error, refresh } = useEditorRead(entityId && supported ? read : undefined)
  const feedback = error ? <ReadError message={error} retry={refresh} /> : null
  if (!row || row.id !== entityId) {
    return feedback
  }
  if (compact && !('kind' in row)) {
    // The listing also includes ownership and historical stage progress.
    // Use the acknowledged selection so a stale listing cannot show the old template.
    const selected = row.relations.find(
      (link) => link.role === 'selected' && link.id === saved.track_collection_id,
    )
    const linked = row.relations.filter((link) => link.entity !== 'trackCollection')
    if (selected) {
      linked.push(selected)
    }
    if (linked.length === 0) {
      return feedback
    }
    return (
      <Stack
        direction="row"
        flexWrap="wrap"
        gap={1}
        sx={{
          width: { xs: '100%', sm: 'auto' },
          maxWidth: '100%',
          '& > *': { width: { xs: '100%', sm: '18rem' }, maxWidth: '100%', flexShrink: 0 },
        }}
        aria-label={messages.editor.linkedEntities}
      >
        {linked.map((link) => {
          const name =
            link.name
              ?.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '')
              .replace(/^[\s·:–—-]+|[\s·:–—-]+$/g, '') || messages.entityList.untitled
          return (
            <RelationshipPanel padded key={link.id} links={[link]}>
              <DirectoryLink href={entityHref(link)}>
                <span title={name}>{name}</span>
              </DirectoryLink>
            </RelationshipPanel>
          )
        })}
        {feedback}
      </Stack>
    )
  }
  let panels
  if ('kind' in row) {
    if (!row.regions?.length && !row.hike_count && !row.track_collection_count) {
      return feedback
    }
    const location = row
    panels = (
      <>
        <RelationshipPanel
          padded
          links={(location.regions ?? []).map((region) => ({
            ...region,
            entity: 'region' as const,
          }))}
        />
        <LocationDisclosures location={location} />
      </>
    )
  } else if (child) {
    panels = <RelationshipPanel links={[{ id: row.id, entity: 'hike', name: row.title }]} />
  } else if (resource === 'track-collections') {
    const links = collectionLinks(row)
    if (links.length === 0) {
      return feedback
    }
    panels = <RelationshipPanel links={links} />
  } else {
    if (row.relations.length === 0) {
      return feedback
    }
    panels =
      resource === 'hikes' ? <HikeRelationships item={row} /> : <RegionRelationships region={row} />
  }
  return (
    <Stack component="section" spacing={0.75} sx={{ pb: withinHeading ? 0 : 2, width: '100%' }}>
      <Typography variant="listingName" component="h2">
        {messages.editor.linkedEntities}
      </Typography>
      {withinHeading ? (
        <Stack
          direction="row"
          alignItems="flex-start"
          flexWrap="wrap"
          gap={1}
          sx={{ '& > *': { width: { xs: '100%', sm: '18rem' }, maxWidth: '100%' } }}
        >
          {panels}
        </Stack>
      ) : (
        panels
      )}
      {feedback}
    </Stack>
  )
}
