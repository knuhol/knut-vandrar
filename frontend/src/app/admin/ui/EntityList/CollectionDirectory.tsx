import { Stack, Typography } from '@mui/material'

import { PanelStack } from '../EditorPanels'
import { DirectoryGroup, DirectoryLink, DirectoryRow } from './DirectoryParts'
import { RelationshipPanel } from './Relations'
import { RelationLink } from './RelationshipLink'
import type { AdminListItem, Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function CollectionRelationships({
  links,
  padded = false,
  columns = false,
}: {
  links: Relation[]
  padded?: boolean
  columns?: boolean
}) {
  if (links.length === 0) {
    return null
  }
  const groups = Map.groupBy(links, (link) => link.entity)
  const roleLabels = messages.trackCollections.roles
  const panels = Array.from(groups, ([entity, group]) => {
    const byId = Map.groupBy(group, (link) => link.id)
    const entities = Array.from(byId.values(), ([link]) => link)
    return (
      <RelationshipPanel
        key={entity}
        padded={padded}
        links={entities}
        renderLink={(link) => (
          <RelationLink
            link={link}
            metadata={byId
              .get(link.id)
              ?.map(({ role }) => roleLabels[role as keyof typeof roleLabels])
              .filter(Boolean)
              .join(' · ')}
          />
        )}
      />
    )
  })
  return columns ? <>{panels}</> : <PanelStack>{panels}</PanelStack>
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
                <CollectionRelationships links={item.relations} columns />
              </DirectoryRow>
            ))}
          </DirectoryGroup>
        )
      })}
    </>
  )
}
