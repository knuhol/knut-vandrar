import { useEffect } from 'react'
import { useInfiniteList, type CrudFilters, type BaseRecord } from '@refinedev/core'
import { Button, Stack } from '@mui/material'
import type { FromSchema, NormalizeOAS } from 'fets'

import { AdminMessage } from '../AdminMessage'
import messages from '@/admin/messages/en.json'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']
export type Location = FromSchema<Schemas['AdminLocationRow']>
export type NamedLink = FromSchema<Schemas['NamedLocationLink']>

// Locations and their open disclosures show all rows. Larger workspaces append
// a bounded page on request while search still covers the full database.
export function useDirectoryItems<T extends BaseRecord>(
  resource: string,
  filters?: CrudFilters,
  { enabled = true, loadAll = true } = {},
) {
  const { query } = useInfiniteList<T>({
    resource,
    filters,
    pagination: { pageSize: 100 },
    queryOptions: { retry: false, enabled },
  })
  const { fetchNextPage, hasNextPage, isFetching, isError } = query
  const pages = query.data?.pages.length
  useEffect(() => {
    if (loadAll && enabled && hasNextPage && !isFetching && !isError) {
      void fetchNextPage()
    }
  }, [loadAll, enabled, hasNextPage, isFetching, isError, fetchNextPage, pages])
  return {
    items: query.data?.pages.flatMap((page) => page.data) ?? [],
    more: hasNextPage && !isError,
    fetching: isFetching,
    loadMore: () => {
      void fetchNextPage()
    },
    total: query.data?.pages[0]?.total ?? 0,
    pending: query.isPending,
    error: query.error,
    retry: () => {
      void (query.isFetchNextPageError ? fetchNextPage() : query.refetch())
    },
  }
}

export function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Stack spacing={0.5}>
      <AdminMessage severity="error" message={message} />
      <Button size="small" variant="text" onClick={retry}>
        {messages.retry}
      </Button>
    </Stack>
  )
}
