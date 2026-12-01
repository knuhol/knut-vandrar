import { resolveFieldConflict } from './confirm'
import { api, ApiError } from './client'
import messages from './messages/en.json'
import { changes, type Change } from './persistence'
import type { Json } from './resources'

/** Existing explicit specialist actions resolve overlapping fields before resubmitting. */
export async function saveFields<T = never>(
  path: string,
  baseline: Json,
  value: Json,
  explicit = true,
  canonical?: T,
) {
  let edits: Change[] = changes(baseline, value)
  if (edits.length === 0) {
    if (canonical !== undefined) {
      return canonical
    }
    throw new Error(messages.persistence.noChanges)
  }
  while (edits.length > 0) {
    try {
      return await api(path, 'PATCH', { changes: edits.map((edit) => ({ ...edit })) })
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('status' in error) ||
        !(error instanceof ApiError) ||
        error.status !== 412 ||
        !explicit ||
        !error.issues.some((issue) => 'current' in issue)
      ) {
        throw error
      }
      const next = [...edits]
      for (const issue of error.issues) {
        const index = next.findIndex(
          (edit) => JSON.stringify(edit.path) === JSON.stringify(issue.path),
        )
        if (index < 0 || !('current' in issue)) {
          throw error
        }
        const local = next[index]
        const choice = await resolveFieldConflict(
          [
            messages.persistence.conflict + ' · ' + issue.path.join('.'),
            messages.persistence.savedValue + ' · ' + JSON.stringify(issue.current),
            messages.persistence.localValue + ' · ' + JSON.stringify(local.value),
          ].join('\n'),
        )
        if (choice === false) {
          throw error
        }
        next[index] = {
          ...local,
          before: issue.current ?? null,
          value: choice === 'saved' ? (issue.current ?? null) : local.value,
        }
      }
      edits = next
    }
  }
  throw new Error(messages.persistence.noChanges)
}
