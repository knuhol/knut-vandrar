import { resolveFieldConflict } from './confirm'
import { ApiError } from './client'
import { patchWithTranslationConfirmation } from './managedTranslations'
import messages from './messages/en.json'
import { changes, fieldAt } from './persistence'
import type { Json } from './resources'

/** Existing explicit specialist actions resolve overlapping fields before resubmitting. */
export async function saveFields<T = never>(
  path: string,
  baseline: Json,
  value: Json,
  explicit = true,
  canonical?: T,
  translationChanges: Json[] = [],
  assertedFields: readonly string[] = [],
) {
  const edits = changes(baseline, value)
  for (const field of assertedFields) {
    if (!edits.some((edit) => edit.path.length === 1 && edit.path[0] === field)) {
      const path = [field]
      edits.push({ path, before: fieldAt(baseline, path), value: fieldAt(value, path) })
    }
  }
  while (edits.length > 0 || translationChanges.length > 0) {
    try {
      return await patchWithTranslationConfirmation(path, {
        changes: edits,
        ...(translationChanges.length > 0 ? { translation_changes: translationChanges } : {}),
      })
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
      for (const issue of error.issues) {
        const index = edits.findIndex(
          (edit) => JSON.stringify(edit.path) === JSON.stringify(issue.path),
        )
        if (index < 0 || !('current' in issue)) {
          throw error
        }
        const local = edits[index]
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
        edits[index] = {
          ...local,
          before: issue.current ?? null,
          value: choice === 'saved' ? (issue.current ?? null) : local.value,
        }
      }
    }
  }
  if (canonical !== undefined) {
    return canonical
  }
  throw new Error(messages.persistence.noChanges)
}
