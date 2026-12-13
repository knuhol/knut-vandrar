import { Stack } from '@mui/material'

import { DraftBadge } from '../../DraftBadge/DraftBadge'
import { PanelStack } from '../../EditorPanels/EditorPanels'
import {
  DirectoryGroup,
  DirectoryLink,
  DirectoryRelationship,
  DirectoryRow,
} from '../DirectoryParts/DirectoryParts'
import { LocalRelationshipCollection } from '../RelationshipCollection/RelationshipCollection'
import { RelationshipDisclosure, RelationshipPanel } from '../Relations/Relations'
import { RelationLink, type NamedRelation } from '../RelationshipLink'
import styles from './CollectionDirectory.module.scss'
import type { AdminListItem, Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function CollectionRelationships({
  links,
  padded = false,
  directoryOwner,
}: {
  links: Relation[]
  padded?: boolean
  directoryOwner?: string
}) {
  if (links.length === 0) {
    return null
  }
  const groups = Map.groupBy(links, (link) => link.entity)
  const roleLabels = messages.trackCollections.roles
  const panels = [...groups]
    .sort(([left], [right]) => Number(left === 'hike') - Number(right === 'hike'))
    .map(([entity, group]) => {
      const byId = Map.groupBy(group, (link) => link.id)
      const entities = Array.from(byId.values(), ([link]) => link)
      function renderLink(link: NamedRelation) {
        return (
          <RelationLink
            link={link}
            metadata={byId
              .get(link.id)
              ?.map(({ role }) => roleLabels[role as keyof typeof roleLabels])
              .filter(Boolean)
              .join(' · ')}
          />
        )
      }
      if (directoryOwner) {
        return (
          <DirectoryRelationship key={entity} column={entity === 'hike' ? 'second' : 'first'}>
            <RelationshipDisclosure entity={entity} count={entities.length} owner={directoryOwner}>
              <LocalRelationshipCollection links={entities} renderLink={renderLink} />
            </RelationshipDisclosure>
          </DirectoryRelationship>
        )
      }

      return (
        <RelationshipPanel key={entity} padded={padded} links={entities} renderLink={renderLink} />
      )
    })

  return directoryOwner ? <>{panels}</> : <PanelStack>{panels}</PanelStack>
}

export function CollectionDirectory({ items }: { items: AdminListItem[] }) {
  const labels = messages.trackCollections
  return (
    <>
      {(['trail', 'hike'] as const).map((category) => {
        const rows = items.filter((item) => item.status === category)
        if (rows.length === 0) {
          return null
        }

        return (
          <DirectoryGroup key={category} title={labels.categories[category]}>
            {rows.map((item) => (
              <DirectoryRow key={item.id} relationshipColumns>
                <Stack direction="row" className={styles.identity}>
                  {item.published === false && <DraftBadge />}
                  <DirectoryLink primary href={adminHref('track-collections', item.id)}>
                    {item.title || messages.entityList.untitled}
                  </DirectoryLink>
                </Stack>
                <CollectionRelationships
                  links={item.relations}
                  directoryOwner={item.title || messages.entityList.untitled}
                />
              </DirectoryRow>
            ))}
          </DirectoryGroup>
        )
      })}
    </>
  )
}
