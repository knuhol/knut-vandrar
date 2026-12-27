import { Stack, Typography } from '@mui/material'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'

import { ResourceListHeader } from '../ResourceListHeader/ResourceListHeader'
import {
  DirectoryGroup,
  EntityDirectoryPresentation,
} from '../EntityList/DirectoryParts/DirectoryParts'
import { AppliedOptions, ListOptions, useListOptions } from '../EntityList/ListOptions/ListOptions'
import { useDirectoryItems } from '../EntityList/DirectoryRead'
import { LocationRow } from './LocationRow/LocationRow'
import { editorDirectoryHref } from '@/admin/editorNavigation'
import { groupLocations, LOCATIONS_DIRECTORY, type AdminLocationRow } from '@/admin/listings'
import { adminHref } from '@/admin/routes'
import type { Resource } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

export function Locations({ resource }: { resource: Resource }) {
  const options = useListOptions('locations')
  const { items, pending, initialPending, error, retry } =
    useDirectoryItems<AdminLocationRow>(LOCATIONS_DIRECTORY)
  useInitialAdminRead({ pending: initialPending, error: error?.message, retry })
  const groups = groupLocations(items, options)
  const total = groups.reduce((count, group) => count + group.rows.length, 0)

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
      <AppliedOptions options={options} total={total} />
      <Stack spacing={3.5} aria-busy={pending}>
        {error && <ReadError message={error.message} retry={retry} />}
        {!pending && !error && total === 0 && (
          <Typography>
            {options.active ? messages.entityList.noMatches : messages.noRecordsYet}
          </Typography>
        )}
        <EntityDirectoryPresentation>
          {groups.map(
            ({ kind, label, entity, rows }) =>
              rows.length > 0 && (
                <DirectoryGroup key={kind} title={label} entity={entity}>
                  {rows.map((location) => (
                    <LocationRow
                      key={location.id}
                      location={location}
                      href={editorDirectoryHref('locations', location.id, options)}
                    />
                  ))}
                </DirectoryGroup>
              ),
          )}
        </EntityDirectoryPresentation>
      </Stack>
    </>
  )
}
