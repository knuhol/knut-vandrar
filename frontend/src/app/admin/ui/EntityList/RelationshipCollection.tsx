import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { Stack, TextField, Typography } from '@mui/material'

import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { useRelationshipTypography } from './DirectoryParts'
import { RelationLink, type NamedRelation } from './RelationshipLink'
import messages from '@/admin/messages/en.json'

const labels = messages.directories.collection
const visibleRows = 5
const readSize = 25

export type RelationshipPageRequest = { query: string; offset: number; limit: number }

type LoadRelationships = (
  page: RelationshipPageRequest,
  signal: AbortSignal,
) => Promise<{ items: NamedRelation[]; total: number }>

export function relationshipNeedsSearch(count: number) {
  return count > visibleRows
}

function RelationshipSearch({
  query,
  onChange,
}: {
  query: string
  onChange: (value: string) => void
}) {
  return (
    <TextField
      label={labels.search}
      value={query}
      onChange={(event) => {
        onChange(event.target.value)
      }}
    />
  )
}

function RelationshipResults({
  items,
  renderLink = (link) => <RelationLink link={link} />,
  scrollable,
  hasActions = false,
  onMore,
  gap = 0.25,
}: {
  items: NamedRelation[]
  renderLink?: (link: NamedRelation) => ReactNode
  scrollable: boolean
  hasActions?: boolean
  onMore?: () => void
  gap?: number
}) {
  const typography = useRelationshipTypography()
  if (items.length === 0) {
    return <Typography variant="body2">{labels.noMatches}</Typography>
  }
  return (
    <Stack
      gap={gap}
      role={scrollable ? 'group' : undefined}
      aria-label={scrollable ? labels.results : undefined}
      tabIndex={scrollable && items.length > visibleRows ? 0 : undefined}
      onScroll={
        onMore
          ? (event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
              if (scrollHeight - scrollTop <= 2 * clientHeight) {
                onMore()
              }
            }
          : undefined
      }
      sx={
        scrollable
          ? (theme) => ({
              typography,
              '--admin-relationship-row-min': 'var(--admin-touch-target)',
              [theme.breakpoints.up('md')]: {
                '--admin-relationship-row-min': hasActions
                  ? 'var(--admin-small-button-height)'
                  : '0px',
              },
              '--admin-relationship-row-height': `max(var(--admin-relationship-row-min), 1lh + ${theme.spacing(0.75)})`,
              maxHeight: `calc(${String(visibleRows)} * var(--admin-relationship-row-height) + ${theme.spacing(gap * (visibleRows - 1))})`,
              overflowY: 'auto',
              alignItems: 'stretch',
              '& > *': { flexShrink: 0 },
            })
          : undefined
      }
    >
      {items.map((link) => (
        <Fragment key={link.id}>{renderLink(link)}</Fragment>
      ))}
    </Stack>
  )
}

export function LocalRelationshipCollection({
  links,
  renderLink,
  hasActions,
}: {
  links: NamedRelation[]
  renderLink?: (link: NamedRelation) => ReactNode
  hasActions?: boolean
}) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState({ term: '', limit: readSize })
  const searchable = relationshipNeedsSearch(links.length)
  const term = query.trim().toLocaleLowerCase()
  const limit = page.term === term ? page.limit : readSize
  const items =
    searchable && term
      ? links.filter(({ name }) =>
          (name || messages.entityList.untitled).toLocaleLowerCase().includes(term),
        )
      : links
  return (
    <Stack gap={0.25}>
      {searchable && <RelationshipSearch query={query} onChange={setQuery} />}
      <RelationshipResults
        key={term}
        items={items.slice(0, limit)}
        renderLink={renderLink}
        hasActions={hasActions}
        scrollable={searchable}
        onMore={
          items.length > limit
            ? () => {
                setPage({ term, limit: limit + readSize })
              }
            : undefined
        }
      />
    </Stack>
  )
}

function PagedRelationships({
  load,
  query,
  searchable,
  inset,
}: {
  load: LoadRelationships
  query: string
  searchable: boolean
  inset: boolean
}) {
  const [previous, setPrevious] = useState<NamedRelation[]>([])
  const offset = previous.length
  const limit = searchable ? readSize : visibleRows
  const read = useCallback(
    (signal: AbortSignal) => load({ query, offset, limit }, signal),
    [load, limit, offset, query],
  )
  const { data, error, refreshing, refresh } = useEditorRead(read)
  const items = data ? [...previous, ...data.items] : previous
  const more = data && !refreshing && !error && data.items.length > 0 && items.length < data.total
  return (
    <Stack aria-busy={refreshing} gap={0.5}>
      {(data || items.length > 0) && (
        <RelationshipResults
          items={items}
          scrollable={searchable}
          gap={inset ? 0.5 : 0.25}
          onMore={
            more
              ? () => {
                  setPrevious(items)
                }
              : undefined
          }
        />
      )}
      {error && <ReadError message={error} retry={refresh} />}
    </Stack>
  )
}

export function RelationshipCollection({
  count,
  load,
  inset = true,
}: {
  count: number
  load: LoadRelationships
  inset?: boolean
}) {
  const [query, setQuery] = useState('')
  const searchable = relationshipNeedsSearch(count)
  const term = searchable ? query.trim() : ''
  return (
    <Stack gap={0.5} sx={{ p: inset ? 0.5 : 0 }}>
      {searchable && <RelationshipSearch query={query} onChange={setQuery} />}
      <PagedRelationships
        key={`${String(searchable)}:${term}`}
        query={term}
        load={load}
        searchable={searchable}
        inset={inset}
      />
    </Stack>
  )
}
