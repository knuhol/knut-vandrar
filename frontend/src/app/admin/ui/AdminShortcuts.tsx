'use client'

import type { AdminNavigation } from './useAdminNavigate'
import { openShortcutDestination } from '@/navigation/shortcutDestination'
import { useDraftHikesShortcut } from '@/navigation/useDraftHikesShortcut'
import { useRepeatedShortcut } from '@/navigation/useRepeatedShortcut'

export function AdminShortcuts({ navigate }: { navigate?: AdminNavigation }) {
  useRepeatedShortcut('w', (newTab) => {
    openShortcutDestination('/', newTab, navigate)
  })
  useDraftHikesShortcut(undefined, navigate)

  return null
}
