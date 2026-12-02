import { adminColor } from '@/admin/palette'

export function recordEntrySx(dirty: boolean, selected = false) {
  return {
    minWidth: 0,
    border: 1,
    borderRadius: 1,
    px: 1.5,
    py: 1,
    borderColor: dirty
      ? adminColor('persistence', 'unsaved')
      : selected
        ? 'primary.main'
        : 'divider',
  } as const
}
