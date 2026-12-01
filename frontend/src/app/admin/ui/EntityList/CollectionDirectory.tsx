import { Stack, Typography } from '@mui/material'

import { DirectoryGroup, DirectoryLink, DirectoryRow } from './DirectoryParts'
import { RelationshipPanel } from './Relations'
import type { AdminListItem, Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function collectionLinks(item: AdminListItem): Relation[] {
  const owner = item.relations.find(
    (link) =>
      link.role === 'owner' &&
      (item.status === 'trail' ? link.entity !== 'hike' : link.entity === 'hike'),
  )
  if (owner) {
    return [owner]
  }
  // A collection without an owner can still be selected or have stage progress on several hikes.
  if (item.status !== 'hike') {
    return []
  }
  const hikes = item.relations.filter((link) => link.entity === 'hike')
  return [...new Map(hikes.map((link) => [link.id, link])).values()]
}

export function CollectionDirectory({ items }: { items: AdminListItem[] }) {
  const labels = messages.trackCollections
  return (
    <>
      {(['trail', 'hike', 'unattached'] as const).map((category) => {
        const rows = items.filter((item) => item.status === category)
        if (rows.length === 0) {
          return null
        }
        return (
          <DirectoryGroup
            key={category}
            title={
              category === 'unattached'
                ? messages.directories.unassigned
                : labels.categories[category]
            }
          >
            {rows.map((item) => (
              <DirectoryRow key={item.id} relationshipColumns>
                <Stack alignItems="start">
                  <DirectoryLink primary href={adminHref('track-collections', item.id)}>
                    {item.title || messages.entityList.untitled}
                  </DirectoryLink>
                  {(item.direction === 'forward' || item.direction === 'backward') && (
                    <Typography variant="listingMetadata" color="text.secondary" sx={{ px: 0.75 }}>
                      {labels[item.direction]}
                    </Typography>
                  )}
                </Stack>
                <RelationshipPanel links={collectionLinks(item)} />
              </DirectoryRow>
            ))}
          </DirectoryGroup>
        )
      })}
    </>
  )
}
