import { useDirectoryItems } from '../EntityList/DirectoryRead'
import { useEditorArrowNavigation } from '../useEditorArrowNavigation'
import { editorDirectoryHref } from '@/admin/editorNavigation'
import {
  groupLocations,
  LOCATIONS_DIRECTORY,
  type AdminLocationRow,
  type ListingOptions,
} from '@/admin/listings'

export function LocationNavigation({ id, options }: { id: string; options: ListingOptions }) {
  const { items, initialPending, fetching, error } =
    useDirectoryItems<AdminLocationRow>(LOCATIONS_DIRECTORY)
  const ordered = groupLocations(items, options).flatMap(({ rows }) => rows)
  // Later pages can change adjacency within either group, especially in descending order.
  useEditorArrowNavigation(id, ordered, !initialPending && !fetching && !error, (next, section) =>
    editorDirectoryHref('locations', next, options, section ?? undefined),
  )

  return null
}
