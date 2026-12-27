import { useDirectoryItems } from '../EntityList/DirectoryRead'
import { ReadError } from '../ReadError'
import { useEditorArrowNavigation } from '../useEditorArrowNavigation'
import { editorDirectoryHref } from '@/admin/editorNavigation'
import {
  groupHikes,
  listingQueryFilters,
  type AdminListItem,
  type ListingOptions,
} from '@/admin/listings'
import messages from '@/admin/messages/en.json'

export function HikeNavigation({ id, options }: { id: string; options: ListingOptions }) {
  const { items, initialPending, error, retry } = useDirectoryItems<AdminListItem>(
    'admin-listings/hikes',
    listingQueryFilters(options),
  )
  const ordered = groupHikes(items).flatMap(({ rows }) => rows)
  // Later pages can add rows to an earlier year group when the list is sorted by title.
  useEditorArrowNavigation(id, ordered, !initialPending && !error, (next, section) =>
    editorDirectoryHref('hikes', next, options, section ?? 'journey'),
  )

  return error ? (
    <ReadError message={messages.keyboardShortcuts.hikeNavigationLoadFailed} retry={retry} />
  ) : null
}
