import type { FromSchema, NormalizeOAS } from 'fets'
import { api, ApiError } from './client'
import { confirmAdmin } from './confirm'
import { adminTargetLocales, type AdminTargetLocale } from './locales'
import messages from './messages/en.json'
import { record, text, type Json } from './resources'
import type { openapi } from '@/generated/openapi'

export type TargetLocale = AdminTargetLocale

// Drafts are persisted one at a time in the existing save order.
export const translationWriteOrder = ['sv', 'cs'] as const satisfies readonly TargetLocale[]

export type TranslationSchema = NormalizeOAS<typeof openapi>['components']['schemas']
export type TranslationUnit = FromSchema<TranslationSchema['FieldTranslationRead']>
export type TranslationBlocker = FromSchema<TranslationSchema['TranslationBlocker']>
export type TranslationAction = FromSchema<TranslationSchema['FieldTranslationWrite']>['action']
export const translationMessages = messages.managedTranslations
export const translationChanged = 'admin-managed-translation-changed'

export function isTranslationRequired(unit: TranslationUnit | undefined) {
  return unit?.missing_policy === 'required'
}

export function translationSubmissionFeedback(result: FromSchema<TranslationSchema['Submission']>) {
  const queued = translationMessages.requestsQueued.replace('{count}', String(result.queued))
  return result.skipped
    ? `${queued} · ${translationMessages.requestsSkipped.replace('{count}', String(result.skipped))}`
    : queued
}

export function isMarkdownField(field: string) {
  return field.split('.').at(-1)?.includes('markdown') === true
}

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

type TranslationContext = Pick<
  TranslationUnit,
  | 'field_type'
  | 'owner_id'
  | 'locale'
  | 'source_fingerprint'
  | 'source_revision'
  | 'target_revision'
>

function translationWrite(
  item: TranslationContext,
  action: TranslationAction,
  value: string | null,
) {
  return {
    action,
    source_fingerprint: item.source_fingerprint ?? '',
    source_revision: item.source_revision,
    target_revision: item.target_revision,
    text: value,
  }
}

function announceTranslationWrite(item: TranslationContext) {
  window.dispatchEvent(
    new CustomEvent(translationChanged, {
      detail: { owner: item.owner_id, field: item.field_type },
    }),
  )
}

export async function writeTranslation(
  item: TranslationContext,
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
      ...translationWrite(item, action, value),
      confirm_protected_removal: confirmProtectedRemoval,
    },
  )) as unknown as TranslationUnit
  announceTranslationWrite(item)
  return result
}

export async function writeEditorialTranslations(
  item: TranslationContext,
  changes: { unit: TranslationContext; action: TranslationAction; value: string | null }[],
) {
  const result = (await api(
    `translations/fields/${translationFieldPath(item.field_type)}/${item.owner_id}`,
    'PATCH',
    {
      changes: changes.map(({ unit, action, value }) => ({
        locale: unit.locale,
        ...translationWrite(unit, action, value),
      })),
    },
  )) as unknown as TranslationUnit[]
  announceTranslationWrite(item)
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
      const languages = adminTargetLocales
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
    if (item.retranslation_requested) {
      options.push('cancel_retranslation')
    } else if (!item.protected && item.configuration_id) {
      options.push('request_retranslation')
    }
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
