'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useList, type CrudFilters } from '@refinedev/core'
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { AdminMessage } from '../AdminMessage'
import { EntityRow } from './EntityRow'
import {
  entityListings,
  listingSorts,
  type AdminListItem,
  type EntityListingResource,
} from '@/admin/listings'
import messages from '@/admin/messages/en.json'

const labels = messages.entityList
const pageSize = 20
const number = new Intl.NumberFormat('en')
const pagerButton = {
  '&[aria-disabled="true"]': {
    color: 'text.disabled',
    borderColor: 'action.disabledBackground',
  },
}

function resultText(total: number, page: number) {
  if (total > pageSize) {
    return labels.pageRange
      .replace('{first}', number.format((page - 1) * pageSize + 1))
      .replace('{last}', number.format(Math.min(total, page * pageSize)))
      .replace('{total}', number.format(total))
  }
  return total === 1 ? labels.result : labels.resultCount.replace('{total}', number.format(total))
}

export function EntityList({
  resource,
  label,
  disabled,
}: {
  resource: EntityListingResource
  label: string
  disabled?: boolean
}) {
  const { filter, recentFirst } = entityListings[resource]
  const defaultSort = recentFirst ? 'recent' : 'title-asc'
  const [sort, setSort] = useState<string>(defaultSort)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchTerm = search.trim()
  const searchPending = appliedSearch !== searchTerm
  const active = Boolean(searchTerm || status || sort !== defaultSort)

  useEffect(() => {
    if (!searchPending) {
      return
    }
    const timer = setTimeout(() => {
      setPage(1)
      setAppliedSearch(searchTerm)
    }, 200)
    return () => {
      clearTimeout(timer)
    }
  }, [searchPending, searchTerm])

  const filters: CrudFilters = [
    { field: 'q', operator: 'eq', value: appliedSearch },
    { field: 'sort', operator: 'eq', value: sort },
  ]
  if (status) {
    filters.push({ field: 'status', operator: 'eq', value: status })
  }
  const { result, query } = useList<AdminListItem>({
    resource: `admin-listings/${resource}`,
    filters,
    pagination: { currentPage: page, pageSize },
    queryOptions: { placeholderData: (previous) => previous },
  })
  const total = result.total ?? 0
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  const ready = !query.isPending && !query.isPlaceholderData && !query.error && !searchPending

  if (ready && page > lastPage) {
    setPage(lastPage)
  }

  const reset = useCallback(() => {
    setPage(1)
    setSort(defaultSort)
    setStatus('')
    setSearch('')
    setAppliedSearch('')
  }, [defaultSort])

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        reset()
      }
    }
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pageshow', restore)
    }
  }, [reset])

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField
          size="small"
          type="search"
          label={labels.search.replace('{resource}', label.toLowerCase())}
          value={search}
          inputRef={searchInput}
          sx={{ flex: '1 1 100%', minWidth: 0, maxWidth: { sm: '40ch' } }}
          slotProps={{ htmlInput: { maxLength: 120 } }}
          onChange={(event) => {
            setSearch(event.target.value)
          }}
        />
        <TextField
          size="small"
          label={labels.sort}
          select
          fullWidth={false}
          value={sort}
          onChange={(event) => {
            setSort(event.target.value)
            setPage(1)
          }}
        >
          {Object.entries(listingSorts(resource)).map(([value, name]) => (
            <MenuItem key={value} value={value}>
              {name}
            </MenuItem>
          ))}
        </TextField>
        {filter && (
          <TextField
            size="small"
            label={filter.label}
            select
            fullWidth={false}
            value={status}
            slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
            onChange={(event) => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            <MenuItem value="">{filter.all}</MenuItem>
            {Object.entries(filter.options).map(([value, name]) => (
              <MenuItem key={value} value={value}>
                {name}
              </MenuItem>
            ))}
          </TextField>
        )}
      </Stack>

      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography role="status" variant="body2" color="text.secondary" sx={{ mr: 'auto' }}>
          {ready && page <= lastPage ? resultText(total, page) : ''}
        </Typography>
        {active && (
          <Button
            size="small"
            variant="text"
            onClick={() => {
              reset()
              searchInput.current?.focus()
            }}
          >
            {labels.reset}
          </Button>
        )}
        {lastPage > 1 && (
          <>
            <Button
              size="small"
              variant="outlined"
              sx={pagerButton}
              aria-disabled={page === 1 || !ready}
              onClick={() => {
                if (ready && page > 1) {
                  setPage(page - 1)
                }
              }}
            >
              {messages.previous}
            </Button>
            <Button
              size="small"
              variant="outlined"
              sx={pagerButton}
              aria-disabled={page >= lastPage || !ready}
              onClick={() => {
                if (ready && page < lastPage) {
                  setPage(page + 1)
                }
              }}
            >
              {messages.next}
            </Button>
          </>
        )}
      </Stack>

      {query.error && (
        <Stack spacing={1}>
          <AdminMessage message={query.error.message} severity="error" />
          <Button size="small" variant="outlined" onClick={() => void query.refetch()}>
            {labels.retry}
          </Button>
        </Stack>
      )}
      <Box aria-busy={query.isPending || query.isPlaceholderData || searchPending}>
        {ready && total === 0 && (
          <Typography>
            {appliedSearch || status ? labels.noMatches : messages.noRecordsYet}
          </Typography>
        )}
        {result.data.length > 0 && (
          <Box
            component="ul"
            sx={{
              p: 0,
              m: 0,
              listStyle: 'none',
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
            }}
          >
            {result.data.map((item) => (
              <EntityRow
                key={item.id}
                item={item}
                resource={resource}
                disabled={disabled || !ready}
              />
            ))}
          </Box>
        )}
      </Box>
    </Stack>
  )
}
