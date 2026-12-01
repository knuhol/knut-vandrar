import { Stack, Typography } from '@mui/material'
import { ReadError } from './ReadError'

import { DirectoryLink, DirectoryRow, DirectoryRows } from './EntityList/DirectoryParts'
import { useDirectoryItems } from './EntityList/DirectoryRead'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { hikeSectionHref, type ChildResource } from '@/admin/routes'

// Old directory and creation bookmarks now enter the owning hike section.
export function ChooseHike({ resource }: { resource: ChildResource }) {
  const { items, error, retry, pending } = useDirectoryItems<AdminListItem>('admin-listings/hikes')
  return (
    <Stack spacing={1} aria-busy={pending}>
      <Typography component="h1" variant="h5">
        {messages.contentResources[resource]}
        {messages.separator}
        {messages.directories.chooseHike}
      </Typography>
      {error && <ReadError message={error.message} retry={retry} />}
      {!pending && !error && items.length === 0 && <Typography>{messages.noRecordsYet}</Typography>}
      <DirectoryRows>
        {items.map((item) => (
          <DirectoryRow key={item.id}>
            <DirectoryLink primary href={hikeSectionHref(item.id, resource)}>
              {item.title || messages.entityList.untitled}
            </DirectoryLink>
          </DirectoryRow>
        ))}
      </DirectoryRows>
    </Stack>
  )
}
