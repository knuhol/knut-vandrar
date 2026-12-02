import { useRef, useState } from 'react'
import { Button, Stack, TextField, Typography } from '@mui/material'

import { AdminDialog } from './AdminDialog'
import { EditorActionRow } from './EditorActions'
import { DirectoryLink, DirectoryRow, DirectoryRows } from './EntityList/DirectoryParts'
import { useDirectoryItems } from './EntityList/DirectoryRead'
import { ReadError } from './ReadError'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

const labels = messages.trackCollections

export function UnfinishedImports() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const { items, pending, error, retry } = useDirectoryItems<{ id: string; name: string }>(
    'track-collections/reviews',
    undefined,
    { enabled: open },
  )
  const needle = query.trim().toLocaleLowerCase('en')
  const visible = items.filter(({ name }) => (name || '').toLocaleLowerCase('en').includes(needle))
  const close = () => {
    setOpen(false)
    setQuery('')
  }

  return (
    <>
      <EditorActionRow inline>
        <Button
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(true)
          }}
        >
          {labels.loadReviews}
        </Button>
      </EditorActionRow>
      <AdminDialog
        open={open}
        title={labels.loadReviews}
        onClose={close}
        focusOnOpen={search}
        actions={<Button onClick={close}>{messages.cancel}</Button>}
      >
        <Stack gap={1}>
          <TextField
            inputRef={search}
            label={labels.searchUnfinishedImports}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
          />
          {pending && <Typography role="status">{messages.loading}</Typography>}
          {error && <ReadError message={error.message} retry={retry} />}
          {!pending && !error && items.length === 0 && (
            <Typography>{labels.noUnfinishedImports}</Typography>
          )}
          {!pending && !error && items.length > 0 && visible.length === 0 && (
            <Typography>{messages.entityList.noMatches}</Typography>
          )}
          {visible.length > 0 && (
            <DirectoryRows>
              {visible.map(({ id, name }) => (
                <DirectoryRow key={id}>
                  <DirectoryLink primary href={adminHref('track-collections', 'reviews', id)}>
                    {name || messages.entityList.untitled}
                  </DirectoryLink>
                </DirectoryRow>
              ))}
            </DirectoryRows>
          )}
        </Stack>
      </AdminDialog>
    </>
  )
}
