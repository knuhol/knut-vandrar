import { useCallback, useEffect } from 'react'
import { Stack } from '@mui/material'
import { useEditorRead } from './useEditorRead'
import { ReadError } from './ReadError'

import { type Location } from './EntityList/DirectoryRead'
import { DirectoryLink } from './EntityList/DirectoryParts'
import { RegionRelationships } from './EntityList/Regions'
import { CollectionRelationships } from './EntityList/CollectionDirectory'
import { RelationshipPanel } from './EntityList/Relations'
import { LocationDisclosures } from './Locations/LocationRow'
import { entityHref, isHikeChild } from '@/admin/routes'
import { api } from '@/admin/client'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { text, type Json } from '@/admin/resources'

export function EditorRelationships({
  resource,
  saved,
  onLocationDependencies,
}: {
  resource: string
  saved: Record<string, Json>
  onLocationDependencies?: (linked: boolean | undefined) => void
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
  useEffect(() => {
    onLocationDependencies?.(
      row?.id === entityId && 'kind' in row
        ? Boolean(row.hike_count || row.track_collection_count)
        : undefined,
    )
  }, [entityId, onLocationDependencies, row])
  const feedback = error ? <ReadError message={error} retry={refresh} /> : null
  if (!row || row.id !== entityId) {
    return feedback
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
        <LocationDisclosures location={location} padded />
      </>
    )
  } else if (child) {
    panels = <RelationshipPanel padded links={[{ id: row.id, entity: 'hike', name: row.title }]} />
  } else if (resource === 'track-collections') {
    if (row.relations.length === 0) {
      return feedback
    }
    panels = <CollectionRelationships padded links={row.relations} />
  } else if (resource === 'hikes') {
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
    panels = linked.map((link) => {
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
    })
  } else {
    if (row.relations.length === 0) {
      return feedback
    }
    panels = <RegionRelationships region={row} padded />
  }
  return (
    <Stack gap={1} minWidth={0}>
      <Stack
        direction="row"
        flexWrap="wrap"
        gap={1}
        sx={{
          maxWidth: '100%',
          '& > *': { width: { xs: '100%', sm: '18rem' }, maxWidth: '100%', flexShrink: 0 },
        }}
        role="group"
        aria-label={messages.editor.linkedEntities}
      >
        {panels}
      </Stack>
      {feedback}
    </Stack>
  )
}
