'use client'

import type { ReactNode } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { ReadError } from '../ReadError'
import { ResourceListHeader } from '../ResourceListHeader/ResourceListHeader'
import styles from './EntityList.module.scss'
import { Hikes } from './Hikes/Hikes'
import { Pages } from './Pages/Pages'
import { CollectionDirectory } from './CollectionDirectory/CollectionDirectory'
import { EntityDirectoryPresentation } from './DirectoryParts/DirectoryParts'
import { AppliedOptions, ListOptions, useListOptions } from './ListOptions/ListOptions'
import { useDirectoryItems } from './DirectoryRead'
import type { AdminListItem, EntityListingResource } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'
import { adminHref } from '@/admin/routes'

export function EntityList({
  resource,
  label,
  children,
}: {
  resource: EntityListingResource
  label: string
  children?: ReactNode
}) {
  const options = useListOptions(resource)
  const { items, total, pending, initialPending, error, retry, more, fetching, loadMore } =
    useDirectoryItems<AdminListItem>(
      `admin-listings/${resource}`,
      [
        { field: 'grouped', operator: 'eq', value: 'true' },
        { field: 'sort', operator: 'eq', value: options.sort },
        { field: 'q', operator: 'eq', value: options.search.trim() },
        ...(options.status
          ? [{ field: 'status', operator: 'eq' as const, value: options.status }]
          : []),
      ],
      { enabled: !options.open, loadAll: false },
    )
  useInitialAdminRead({ pending: initialPending, error: error?.message, retry })

  return (
    <Stack spacing={2}>
      <ResourceListHeader
        resource={resource}
        label={label}
        create={{
          href: adminHref(resource, 'new'),
          entity:
            resource === 'track-collections'
              ? messages.trackCollections.entity
              : (resources.find((option) => option.name === resource)?.kind ?? label),
        }}
      >
        <ListOptions options={options} label={label} />
      </ResourceListHeader>
      {children}
      <AppliedOptions options={options} total={total} />
      {error && <ReadError message={error.message} retry={retry} />}
      {!pending && !error && items.length === 0 && (
        <Typography>
          {options.active ? messages.entityList.noMatches : messages.noRecordsYet}
        </Typography>
      )}
      <Box aria-busy={pending}>
        <EntityDirectoryPresentation>
          <Stack spacing={3.5}>
            {resource === 'hikes' && <Hikes items={items} />}
            {resource === 'page-locales' && (
              <Pages items={items} descending={options.sort === 'title-desc'} />
            )}
            {resource === 'track-collections' && <CollectionDirectory items={items} />}
          </Stack>
        </EntityDirectoryPresentation>
        {more && (
          <Stack direction="row" className={styles.pagination}>
            <Button size="small" variant="outlined" disabled={fetching} onClick={loadMore}>
              {fetching ? messages.loading : messages.loadMoreRecords}
            </Button>
            <Typography variant="body2" color="text.secondary">
              {messages.entityList.pageRange
                .replace('{first}', '1')
                .replace('{last}', String(items.length))
                .replace('{total}', String(total))}
            </Typography>
          </Stack>
        )}
      </Box>
    </Stack>
  )
}
