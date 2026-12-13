import { useCallback, useEffect, useRef } from 'react'
import { Stack } from '@mui/material'
import { useEditorRead } from '../useEditorRead'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'

import { type Location } from '../EntityList/DirectoryRead'
import { CollectionRelationships } from '../EntityList/CollectionDirectory/CollectionDirectory'
import { RelationshipPanel } from '../EntityList/Relations/Relations'
import { LocationDisclosures } from '../Locations/LocationRow/LocationRow'
import styles from './EditorRelationships.module.scss'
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
  onLocationDependencies?: (
    dependencies:
      | {
          linked: boolean
          publishedHikes: boolean
        }
      | undefined,
  ) => void
}) {
  const entityId = text(saved.id)
  const path = resource === 'locations' ? 'locations/directory' : resource
  const read = useCallback(
    async (signal: AbortSignal) => {
      const result = await api(
        'admin-listings/' + path + '?limit=1&entity_id=' + encodeURIComponent(entityId),
        'GET',
        undefined,
        signal,
      )
      return (result as unknown as { items?: (AdminListItem | Location)[] }).items?.[0]
    },
    [path, entityId],
  )
  const supported = ['hikes', 'locations', 'track-collections'].includes(resource)
  const enabled = Boolean(entityId && supported)
  const {
    data: row,
    error,
    refresh,
    refreshing,
    invalidate,
  } = useEditorRead(enabled ? read : undefined)
  const lastSaved = useRef(saved)
  useEffect(() => {
    if (lastSaved.current !== saved) {
      lastSaved.current = saved
      invalidate()
    }
  }, [invalidate, saved])
  useInitialAdminRead({ pending: enabled && refreshing, error, retry: refresh })
  useEffect(() => {
    onLocationDependencies?.(
      row?.id === entityId && 'kind' in row
        ? {
            linked: Boolean(row.hike_count || row.track_collection_count),
            publishedHikes: row.has_published_hikes,
          }
        : undefined,
    )
  }, [entityId, onLocationDependencies, row])
  const feedback = error ? <ReadError message={error} retry={refresh} /> : null
  if (!row || row.id !== entityId) {
    return feedback
  }
  let panels
  if ('kind' in row) {
    if (!row.hike_count && !row.track_collection_count) {
      return feedback
    }
    const location = row
    panels = (
      <>
        <LocationDisclosures location={location} padded />
      </>
    )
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
    const links = linked.map((link) => {
      const name =
        link.name
          ?.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '')
          .replace(/^[\s·:–—-]+|[\s·:–—-]+$/g, '') || messages.entityList.untitled
      return { ...link, name }
    })
    panels = Array.from(
      Map.groupBy(links, (link) => link.entity),
      ([entity, group]) => <RelationshipPanel padded key={entity} links={group} />,
    )
  }

  return (
    <Stack className={styles.relationships}>
      <Stack
        direction="row"
        role="group"
        aria-label={messages.editor.linkedEntities}
        className={styles.panels}
      >
        {panels}
      </Stack>
      {feedback}
    </Stack>
  )
}
