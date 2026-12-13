import { useCallback } from 'react'

import { EditorRecord } from '../EditorRecord/EditorRecord'
import { TagRegistry } from './TagRegistry/TagRegistry'
import { TagEditor } from './TagEditor/TagEditor'
import { TagGroupEditor } from './TagGroupEditor/TagGroupEditor'
import {
  readTagRegistry,
  tagApi,
  type TagDefinition,
  type TagGroup,
  type TagGroupSummary,
} from '@/admin/tags'
import type { AdminRoute } from '@/admin/routes'

export function TagsWorkspace({
  route,
  onDirtyChange,
}: {
  route: Extract<AdminRoute, { workspace: 'tags' }>
  onDirtyChange: (dirty: boolean) => void
}) {
  const { recordId, group, reorder } = route
  const id = recordId ?? ''
  const readGroup = useCallback(
    (signal: AbortSignal) => tagApi<TagGroup>('/groups/' + id, 'GET', undefined, signal),
    [id],
  )
  const readTag = useCallback(
    async (signal: AbortSignal) => {
      const [tag, groups] = await Promise.all([
        id === 'new' ? undefined : tagApi<TagDefinition>('/' + id, 'GET', undefined, signal),
        tagApi<TagGroupSummary[]>('/group-options', 'GET', undefined, signal),
      ])
      return { tag, groups }
    },
    [id],
  )
  if (!recordId) {
    return reorder ? (
      <EditorRecord read={readTagRegistry}>
        {(data) => <TagRegistry initial={data} onDirtyChange={onDirtyChange} />}
      </EditorRecord>
    ) : (
      <TagRegistry onDirtyChange={onDirtyChange} />
    )
  }
  if (group) {
    return recordId === 'new' ? (
      <TagGroupEditor onDirtyChange={onDirtyChange} />
    ) : (
      <EditorRecord read={readGroup}>
        {(data) => <TagGroupEditor initial={data} onDirtyChange={onDirtyChange} />}
      </EditorRecord>
    )
  }

  return (
    <EditorRecord read={readTag}>
      {({ tag, groups }) => (
        <TagEditor initial={tag} groups={groups} onDirtyChange={onDirtyChange} />
      )}
    </EditorRecord>
  )
}
