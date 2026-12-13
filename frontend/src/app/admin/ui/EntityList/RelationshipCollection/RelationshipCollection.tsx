import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { Stack, TextField, Typography } from '@mui/material'

import { ReadError } from '../../ReadError'
import { useEditorRead } from '../../useEditorRead'
import { useRelationshipTypography } from '../DirectoryParts/DirectoryParts'
import { RelationLink, type NamedRelation } from '../RelationshipLink'
import styles from './RelationshipCollection.module.scss'
import messages from '@/admin/messages/en.json'

const labels = messages.directories.collection
const VISIBLE_ROWS = 5
const READ_SIZE = 25

export type RelationshipPageRequest = { query: string; offset: number; limit: number }

type LoadRelationships = (
  page: RelationshipPageRequest,
  signal: AbortSignal,
) => Promise<{ items: NamedRelation[]; total: number }>

export function relationshipNeedsSearch(count: number) {
  return count > VISIBLE_ROWS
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
  inset = false,
}: {
  items: NamedRelation[]
  renderLink?: (link: NamedRelation) => ReactNode
  scrollable: boolean
  hasActions?: boolean
  onMore?: () => void
  inset?: boolean
}) {
  const typography = useRelationshipTypography()
  if (items.length === 0) {
    return <Typography variant="body2">{labels.noMatches}</Typography>
  }

  return (
    <Typography
      component="div"
      variant={scrollable ? typography : 'inherit'}
      role={scrollable ? 'group' : undefined}
      aria-label={scrollable ? labels.results : undefined}
      tabIndex={scrollable && items.length > VISIBLE_ROWS ? 0 : undefined}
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
      className={styles.results}
      data-scrollable={scrollable || undefined}
      data-inset={inset || undefined}
      data-actions={hasActions || undefined}
      style={{ '--admin-visible-rows': VISIBLE_ROWS }}
    >
      {items.map((link) => (
        <Fragment key={link.id}>{renderLink(link)}</Fragment>
      ))}
    </Typography>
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
  const [page, setPage] = useState({ term: '', limit: READ_SIZE })
  const searchable = relationshipNeedsSearch(links.length)
  const term = query.trim().toLocaleLowerCase()
  const limit = page.term === term ? page.limit : READ_SIZE
  const items =
    searchable && term
      ? links.filter(({ name }) =>
          (name || messages.entityList.untitled).toLocaleLowerCase().includes(term),
        )
      : links

  return (
    <Stack className={styles.local}>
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
                setPage({ term, limit: limit + READ_SIZE })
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
  const limit = searchable ? READ_SIZE : VISIBLE_ROWS
  const read = useCallback(
    (signal: AbortSignal) => load({ query, offset, limit }, signal),
    [load, limit, offset, query],
  )
  const { data, error, refreshing, refresh } = useEditorRead(read)
  const items = data ? [...previous, ...data.items] : previous
  const more = data && !refreshing && !error && data.items.length > 0 && items.length < data.total

  return (
    <Stack aria-busy={refreshing} className={styles.paged}>
      {(data || items.length > 0) && (
        <RelationshipResults
          items={items}
          scrollable={searchable}
          inset={inset}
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
    <Stack className={styles.collection} data-inset={inset || undefined}>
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
