import { useCallback, useState } from 'react'
import { Button, Stack, TextField, Typography } from '@mui/material'

import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { RelationLink, type NamedRelation } from './Relations'
import messages from '@/admin/messages/en.json'

const labels = messages.directories.collection

export type RelationshipPageRequest = { query: string; offset: number; limit: number }

export function RelationshipCollection({
  count,
  load,
  pageSize = 12,
}: {
  count: number
  load: (
    page: RelationshipPageRequest,
    signal: AbortSignal,
  ) => Promise<{ items: NamedRelation[]; total: number }>
  pageSize?: number
}) {
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const searchable = count > pageSize
  const read = useCallback(
    (signal: AbortSignal) =>
      load(
        { query: searchable ? query : '', offset: searchable ? offset : 0, limit: pageSize },
        signal,
      ),
    [load, offset, pageSize, query, searchable],
  )
  const { data, error, refresh } = useEditorRead(read)

  return (
    <Stack gap={0.5} sx={{ p: 0.5 }}>
      {searchable && (
        <TextField
          label={labels.search}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setOffset(0)
          }}
        />
      )}
      {data?.items.map((item) => (
        <RelationLink key={item.id} link={item} />
      ))}
      {data?.items.length === 0 && <Typography variant="body2">{labels.noMatches}</Typography>}
      {error && <ReadError message={error} retry={refresh} />}
      {searchable && data && (offset > 0 || data.total > pageSize) && (
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button
            size="small"
            disabled={!offset}
            onClick={() => {
              setOffset(offset - pageSize)
            }}
          >
            {labels.previous}
          </Button>
          <Button
            size="small"
            disabled={offset + pageSize >= data.total}
            onClick={() => {
              setOffset(offset + pageSize)
            }}
          >
            {labels.next}
          </Button>
        </Stack>
      )}
    </Stack>
  )
}
