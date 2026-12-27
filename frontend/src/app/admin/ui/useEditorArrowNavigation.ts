import { useAdminPageVisible } from './AdminPage/AdminPage'
import { useEditorSections } from './EditorSections/EditorSections'
import { useAdminNavigate } from './useAdminNavigate'
import { allowsEditorArrowShortcut } from '@/admin/shortcuts'
import { usePageShortcut } from '@/navigation/usePageShortcut'

export function useEditorArrowNavigation(
  id: string,
  ordered: readonly { id: string }[],
  ready: boolean,
  href: (id: string, section: string | null) => string,
) {
  const navigate = useAdminNavigate()
  const pageVisible = useAdminPageVisible()
  const { activeSection } = useEditorSections()
  const index = ordered.findIndex((item) => item.id === id)
  const enabled = pageVisible && ready && index >= 0

  function move(destination: { id: string } | undefined, event: KeyboardEvent) {
    if (!destination || document.hidden || !allowsEditorArrowShortcut(event)) {
      return false
    }

    navigate(href(destination.id, activeSection))
  }

  usePageShortcut('arrowleft', (event) => move(ordered[index - 1], event), { enabled })
  usePageShortcut('arrowright', (event) => move(ordered[index + 1], event), { enabled })
}
