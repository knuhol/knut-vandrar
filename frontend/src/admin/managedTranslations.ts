import type { FromSchema, NormalizeOAS } from 'fets'
import { api, ApiError } from './client'
import { confirmAdmin } from './confirm'
import messages from './messages/en.json'
import { record, text, type Json } from './resources'
import type { openapi } from '@/generated/openapi'

export const targetLocales = ['sv', 'cs'] as const
export type TargetLocale = (typeof targetLocales)[number]
export type TranslationSchema = NormalizeOAS<typeof openapi>['components']['schemas']
export type TranslationUnit = FromSchema<TranslationSchema['FieldTranslationRead']>
export type TranslationBlocker = FromSchema<TranslationSchema['TranslationBlocker']>
export type TranslationAction = FromSchema<TranslationSchema['FieldTranslationWrite']>['action']
export const translationMessages = messages.managedTranslations
export const translationChanged = 'admin-managed-translation-changed'

export function translationFieldPath(field: string) {
  return field
    .split('.')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export async function readTranslation(field: string, owner: string, signal?: AbortSignal) {
  const data = await api(
    `translations/fields/${translationFieldPath(field)}/${owner}`,
    'GET',
    undefined,
    signal,
  )
  if (!Array.isArray(data)) {
    throw new TypeError(messages.loadFailed)
  }
  return data as unknown as TranslationUnit[]
}

export async function writeTranslation(
  item: Pick<
    TranslationUnit,
    | 'field_type'
    | 'owner_id'
    | 'locale'
    | 'source_fingerprint'
    | 'source_revision'
    | 'target_revision'
  >,
  action: TranslationAction,
  value: string | null = null,
  owner: string | null = null,
  confirmProtectedRemoval = false,
) {
  const query = owner ? `?draft_owner=${encodeURIComponent(owner)}` : ''
  const result = (await api(
    `translations/fields/${translationFieldPath(item.field_type)}/${item.owner_id}/${item.locale}${query}`,
    'PATCH',
    {
      action,
      source_fingerprint: item.source_fingerprint ?? '',
      source_revision: item.source_revision,
      target_revision: item.target_revision,
      text: value,
      confirm_protected_removal: confirmProtectedRemoval,
    },
  )) as unknown as TranslationUnit
  window.dispatchEvent(
    new CustomEvent(translationChanged, {
      detail: { owner: item.owner_id, field: item.field_type },
    }),
  )
  return result
}

export async function patchWithTranslationConfirmation(path: string, body: Record<string, Json>) {
  const protectedRemovals: Record<string, Json> = {}
  async function submit(): Promise<Json> {
    try {
      const result = await api(
        path,
        'PATCH',
        Object.keys(protectedRemovals).length > 0
          ? { ...body, protected_translation_removals: protectedRemovals }
          : body,
      )
      if (
        Array.isArray(body.changes) &&
        body.changes.some((change) => {
          const path = record(change).path
          return Array.isArray(path) && path[0] === 'english'
        })
      ) {
        const owner = path.split('?')[0].split('/').at(-1)
        window.dispatchEvent(new CustomEvent(translationChanged, { detail: { owner } }))
      }
      return result
    } catch (error) {
      const details = error instanceof ApiError ? record(error.detail) : {}
      if (details.code !== 'protected_translation_removal') {
        throw error
      }
      const field = text(details.field)
      const targets = record(details.targets)
      const languages = targetLocales
        .filter((locale) => targets[locale])
        .map((locale) => messages.galleryLanguages[locale])
        .join(', ')
      if (
        !(await confirmAdmin(
          'delete',
          translationMessages.removeSourcePrompt.replace('{languages}', languages),
        ))
      ) {
        throw new Error(translationMessages.removalCancelled, { cause: error })
      }
      protectedRemovals[field] = targets
      return submit()
    }
  }
  return submit()
}

export function translationActions(item: TranslationUnit): TranslationAction[] {
  if (item.availability !== 'available') {
    return []
  }
  const options: TranslationAction[] = []
  if (item.freshness === 'outdated') {
    options.push('promote')
  } else if (!item.approved) {
    options.push('approve')
  }
  if (item.approved) {
    options.push('revoke_approval')
  }
  if (!item.protection_locked) {
    options.push(item.protected ? 'remove_protection' : 'protect')
  }
  return options
}

export function savedTranslationBlockers(data: Json | undefined) {
  return Array.isArray(data) ? (data as unknown as TranslationBlocker[]) : []
}

export function hikeTranslationBlockerSection(field: string) {
  const [owner, label] = field.split('.')
  if (owner === 'hike') {
    return label === 'title' ? 'journey' : 'englishContent'
  }
  if (owner === 'photo') {
    return 'gallery'
  }
  if (owner === 'achievement') {
    return 'achievements'
  }
  return 'geography'
}
