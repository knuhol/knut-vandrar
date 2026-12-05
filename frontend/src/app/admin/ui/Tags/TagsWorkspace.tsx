import { Alert } from '@mui/material'
import { EditorRecord } from '../EditorRecord'
import { TagRegistry } from './TagRegistry'
import { TagEditor } from './TagEditor'
import { TagGroupEditor } from './TagGroupEditor'
import { readTagRegistry } from '@/admin/tags'
import type { AdminRoute } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

export function TagsWorkspace({
  route,
  onDirtyChange,
}: {
  route: Extract<AdminRoute, { workspace: 'tags' }>
  onDirtyChange: (dirty: boolean) => void
}) {
  const { recordId, group, reorder } = route
  return (
    <EditorRecord read={readTagRegistry}>
      {(data) => {
        if (!recordId) {
          return (
            <TagRegistry
              key={String(Boolean(reorder))}
              initial={data}
              reorder={Boolean(reorder)}
              onDirtyChange={onDirtyChange}
            />
          )
        }
        if (group) {
          const saved = data.groups.find((entry) => entry.id === recordId)
          if (recordId !== 'new' && !saved) {
            return <Alert severity="error">{messages.tags.deleted}</Alert>
          }
          return <TagGroupEditor initial={saved} tags={data.tags} onDirtyChange={onDirtyChange} />
        }
        const saved = data.tags.find((entry) => entry.id === recordId)
        if (recordId !== 'new' && !saved) {
          return <Alert severity="error">{messages.tags.deleted}</Alert>
        }
        return <TagEditor initial={saved} groups={data.groups} onDirtyChange={onDirtyChange} />
      }}
    </EditorRecord>
  )
}
