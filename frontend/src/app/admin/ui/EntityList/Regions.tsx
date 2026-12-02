import { Stack, Typography } from '@mui/material'

import { DirectoryLink, DirectoryRow, DirectoryRows } from './DirectoryParts'
import { formatCountries, RelationLink, RelationshipDisclosure } from './Relations'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function RegionRelationships({
  region,
  padded,
}: {
  region: AdminListItem
  padded?: boolean
}) {
  const name = region.title || messages.entityList.untitled
  const members = region.relations.filter(
    (link) => link.entity === 'hikingArea' || link.entity === 'trail',
  )
  return (
    <>
      {members.length === 0 && (
        <Typography variant="listingMetadata" color="text.secondary">
          {messages.directories.noMembers}
        </Typography>
      )}
      {(['hikingArea', 'trail'] as const).map((entity) => {
        const links = members.filter((link) => link.entity === entity)
        return (
          links.length > 0 && (
            <RelationshipDisclosure
              key={entity}
              entity={entity}
              count={links.length}
              owner={name}
              padded={padded}
            >
              <Stack spacing={0.25}>
                {links.map((link) => (
                  <RelationLink
                    key={link.id}
                    link={link}
                    metadata={formatCountries(link.countries)}
                  />
                ))}
              </Stack>
            </RelationshipDisclosure>
          )
        )
      })}
    </>
  )
}

export function Regions({ items }: { items: AdminListItem[] }) {
  return (
    <DirectoryRows>
      {items.map((region) => {
        const name = region.title || messages.entityList.untitled
        return (
          <DirectoryRow key={region.id} relationshipColumns>
            <DirectoryLink primary href={adminHref('regions', region.id)}>
              {name}
            </DirectoryLink>
            <RegionRelationships region={region} />
          </DirectoryRow>
        )
      })}
    </DirectoryRows>
  )
}
