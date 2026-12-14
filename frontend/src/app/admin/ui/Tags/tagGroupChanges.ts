import { changedOrderIds } from '../orderChanges'
import type { TagDetails } from './TagEditor/TagEditor'
import type { TagDefinition } from '@/admin/tags'

export type Member = { id: string; tag?: TagDefinition }
export type MemberEdits = Pick<TagDetails, 'english' | 'icon' | 'similarity_acknowledgment'>
export type MemberChange = {
  id: string
  name: string
  kind: 'created' | 'added' | 'moved' | 'removed' | 'reordered' | 'edited'
}

export function groupMemberChanges(
  saved: readonly TagDefinition[],
  members: readonly Member[],
  drafts: Partial<Record<string, MemberEdits>>,
  translated: Partial<Record<string, boolean>>,
  untitled: string,
) {
  const savedIds = new Set(saved.map(({ id }) => id))
  const memberIds = new Set(members.map(({ id }) => id))
  const retained = saved.filter(({ id }) => memberIds.has(id))
  const order = members.filter(({ id }) => savedIds.has(id))
  const reordered = changedOrderIds(retained, order)
  const pending: MemberChange[] = saved.flatMap(({ id, name }) =>
    memberIds.has(id) ? [] : [{ id, name, kind: 'removed' }],
  )

  for (const { id, tag } of members) {
    const draft = drafts[id]
    const name = draft?.english.name.trim() || tag?.name || untitled
    if (!savedIds.has(id)) {
      let changeKind: 'created' | 'moved' | 'added'
      if (!tag) {
        changeKind = 'created'
      } else if (tag.group_id) {
        changeKind = 'moved'
      } else {
        changeKind = 'added'
      }

      pending.push({ id, name, kind: changeKind })
    }
    if (reordered.has(id)) {
      pending.push({ id, name, kind: 'reordered' })
    }
    if (
      tag &&
      (translated[id] || (draft && (draft.english.name !== tag.name || draft.icon !== tag.icon)))
    ) {
      pending.push({ id, name, kind: 'edited' })
    }
  }

  return pending
}
