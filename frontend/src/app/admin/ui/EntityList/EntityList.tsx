'use client'

import type { ReactNode } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { Hikes } from './Hikes'
import { Regions } from './Regions'
import { Pages } from './Pages'
import { CollectionDirectory } from './CollectionDirectory'
import { EntityIcon } from './DirectoryParts'
import { AppliedOptions, ListOptions, useListOptions } from './ListOptions'
import { ReadError, useDirectoryItems } from './DirectoryRead'
import { resourceIdentity } from '@/admin/entities'
import type { AdminListItem, EntityListingResource } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function EntityList({
  resource,
  label,
  children,
  disabled = false,
}: {
  resource: EntityListingResource
  label: string
  children?: ReactNode
  disabled?: boolean
}) {
  const options = useListOptions(resource)
  const { items, total, pending, error, retry, more, fetching, loadMore } =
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
  const entity = resourceIdentity(resource)
  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography
          variant="h5"
          component="h1"
          sx={{ display: 'flex', gap: 1, alignItems: 'center' }}
        >
          {entity && <EntityIcon entity={entity} size={23} />} {label}
        </Typography>
        <Stack direction="row" alignItems="center" spacing={1}>
          <ListOptions options={options} label={label} />
          {resource !== 'track-collections' && (
            <Button href={adminHref(resource, 'new')}>{messages.create}</Button>
          )}
        </Stack>
      </Stack>
      {children}
      <AppliedOptions options={options} total={total} />
      {error && <ReadError message={error.message} retry={retry} />}
      {!pending && !error && items.length === 0 && (
        <Typography>
          {options.active ? messages.entityList.noMatches : messages.noRecordsYet}
        </Typography>
      )}
      <Box inert={disabled} aria-busy={pending}>
        <Stack spacing={3.5}>
          {resource === 'hikes' && <Hikes items={items} />}
          {resource === 'regions' && <Regions items={items} />}
          {resource === 'page-locales' && (
            <Pages items={items} descending={options.sort === 'title-desc'} />
          )}
          {resource === 'track-collections' && <CollectionDirectory items={items} />}
        </Stack>
        {more && (
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mt: 1 }}>
            <Button size="small" variant="text" disabled={fetching} onClick={loadMore}>
              {messages.loadMoreRecords}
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
