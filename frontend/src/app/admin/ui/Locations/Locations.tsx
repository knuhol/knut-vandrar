import { Stack, Typography } from '@mui/material'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'

import { ResourceListHeader } from '../ResourceListHeader/ResourceListHeader'
import {
  DirectoryGroup,
  EntityDirectoryPresentation,
} from '../EntityList/DirectoryParts/DirectoryParts'
import { AppliedOptions, ListOptions, useListOptions } from '../EntityList/ListOptions/ListOptions'
import { useDirectoryItems, type Location } from '../EntityList/DirectoryRead'
import { LocationRow } from './LocationRow/LocationRow'
import { adminHref } from '@/admin/routes'
import type { Resource } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

const groups = [
  { kind: 'trail', label: messages.locationDirectory.trails, entity: 'trail' },
  { kind: 'area', label: messages.locationDirectory.areas, entity: 'hikingArea' },
] as const

export function Locations({ resource }: { resource: Resource }) {
  const options = useListOptions('locations')
  const { items, pending, initialPending, error, retry } = useDirectoryItems<Location>(
    'admin-listings/locations/directory',
  )
  useInitialAdminRead({ pending: initialPending, error: error?.message, retry })
  const terms = options.search.toLocaleLowerCase('en').trim().split(/\s+/)
  const visible = items.filter(
    (item) =>
      (!options.status || options.status === item.kind) &&
      terms.every((term) => (item.name ?? '').toLocaleLowerCase('en').includes(term)),
  )
  if (options.sort === 'title-desc') {
    visible.reverse()
  }

  return (
    <>
      <ResourceListHeader
        resource={resource.name}
        label={resource.label}
        identities={groups.map(({ entity }) => entity)}
        create={{ href: adminHref(resource.name, 'new'), entity: resource.kind }}
      >
        <ListOptions options={options} label={resource.label} />
      </ResourceListHeader>
      <AppliedOptions options={options} total={visible.length} />
      <Stack spacing={3.5} aria-busy={pending}>
        {error && <ReadError message={error.message} retry={retry} />}
        {!pending && !error && visible.length === 0 && (
          <Typography>
            {options.active ? messages.entityList.noMatches : messages.noRecordsYet}
          </Typography>
        )}
        <EntityDirectoryPresentation>
          {groups.map((group) => {
            const locations = visible.filter((location) => location.kind === group.kind)
            return (
              locations.length > 0 && (
                <DirectoryGroup key={group.kind} title={group.label} entity={group.entity}>
                  {locations.map((location) => (
                    <LocationRow key={location.id} location={location} />
                  ))}
                </DirectoryGroup>
              )
            )
          })}
        </EntityDirectoryPresentation>
      </Stack>
    </>
  )
}
