import { useAdminPageVisible } from '../AdminPage/AdminPage'
import { useDirectoryItems } from '../EntityList/DirectoryRead'
import { useEditorSections } from '../EditorSections/EditorSections'
import { ReadError } from '../ReadError'
import { useAdminNavigate } from '../useAdminNavigate'
import { hikeEditorHref } from '@/admin/hikeNavigation'
import {
  groupHikes,
  listingQueryFilters,
  type AdminListItem,
  type ListingOptions,
} from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { allowsHikeArrowShortcut } from '@/admin/shortcuts'
import { usePageShortcut } from '@/navigation/usePageShortcut'

export function HikeNavigation({ id, options }: { id: string; options: ListingOptions }) {
  const navigate = useAdminNavigate()
  const pageVisible = useAdminPageVisible()
  const { activeSection } = useEditorSections()
  const { items, initialPending, error, retry } = useDirectoryItems<AdminListItem>(
    'admin-listings/hikes',
    listingQueryFilters(options),
  )
  const ordered = groupHikes(items).flatMap(({ rows }) => rows)
  const index = ordered.findIndex((item) => item.id === id)
  // Later pages can add rows to an earlier year group when the list is sorted by title.
  const enabled = pageVisible && !initialPending && !error && index >= 0

  function move(destination: AdminListItem | undefined, event: KeyboardEvent) {
    if (!destination || !allowsHikeArrowShortcut(event)) {
      return false
    }

    navigate(hikeEditorHref(destination.id, options, activeSection ?? 'journey'))
  }

  usePageShortcut('arrowleft', (event) => move(ordered[index - 1], event), { enabled })
  usePageShortcut('arrowright', (event) => move(ordered[index + 1], event), { enabled })

  return error ? (
    <ReadError message={messages.keyboardShortcuts.hikeNavigationLoadFailed} retry={retry} />
  ) : null
}
