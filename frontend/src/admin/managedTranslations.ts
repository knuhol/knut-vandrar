import type { FromSchema, NormalizeOAS } from 'fets'
import { api, ApiError } from './client'
import { confirmAdmin } from './confirm'
import { adminTargetLocales, type AdminTargetLocale } from './locales'
import messages from './messages/en.json'
import { record, text, type Json } from './resources'
import type { openapi } from '@/generated/openapi'

export type TargetLocale = AdminTargetLocale

export type TranslationSchema = NormalizeOAS<typeof openapi>['components']['schemas']
export type TranslationUnit = FromSchema<TranslationSchema['FieldTranslationRead']>
export type TranslationBlocker = FromSchema<TranslationSchema['TranslationBlocker']>
export type TranslationAction = FromSchema<TranslationSchema['FieldTranslationWrite']>['action']
export const translationMessages = messages.managedTranslations
export const TRANSLATION_CHANGED = 'admin-managed-translation-changed'

export type NormalizationInput = FromSchema<TranslationSchema['NormalizeTranslation']>
export type NormalizedText = FromSchema<TranslationSchema['NormalizedTranslation']>
type SectionTarget = FromSchema<TranslationSchema['SectionTranslationChange']>

export type CaptureTargetEdits = () => {
  inputs: NormalizationInput[]
  prepare: (normalized: NormalizedText[]) => Promise<SectionTarget[]>
  accept: (saved: TranslationUnit[]) => void
}

export function captureSectionTranslations(fields: Iterable<CaptureTargetEdits>) {
  const plans = Array.from(fields, (capture) => capture())
  return {
    count: plans.reduce((count, plan) => count + plan.inputs.length, 0),
    async prepare() {
      if (plans.length === 0) {
        return []
      }
      const inputs = plans.flatMap((plan) => plan.inputs)
      const normalized = inputs.length > 0 ? await normalizeTranslations(inputs) : []
      const edits = []
      let offset = 0
      for (const plan of plans) {
        edits.push(...(await plan.prepare(normalized.slice(offset, offset + plan.inputs.length))))
        offset += plan.inputs.length
      }

      return edits
    },
    accept(response: unknown) {
      if (plans.length > 0) {
        const saved = (response as { section_translations?: TranslationUnit[] })
          .section_translations
        if (saved) {
          plans.forEach((plan) => {
            plan.accept(saved)
          })
        }
      }
    },
  }
}

export async function normalizeTranslations(inputs: NormalizationInput[], signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000)
  return (await api(
    'translations/normalize',
    'POST',
    inputs,
    signal ? AbortSignal.any([signal, timeout]) : timeout,
  )) as unknown as NormalizedText[]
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

export async function readTranslation(
  field: string,
  owner: string,
  signal?: AbortSignal,
  sourceId?: string | null,
) {
  const data = await api(
    `translations/fields/${translationFieldPath(field)}/${owner}${sourceId ? '?source_id=' + sourceId : ''}`,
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
    new CustomEvent(TRANSLATION_CHANGED, {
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
  sourceId?: string | null,
) {
  const params = new URLSearchParams()
  if (owner) {
    params.set('draft_owner', owner)
  }
  if (sourceId) {
    params.set('source_id', sourceId)
  }
  const query = params.size > 0 ? '?' + params.toString() : ''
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

export async function patchWithTranslationConfirmation(
  path: string,
  body: Record<string, Json>,
  onWriting?: (writing: boolean) => void,
) {
  const protectedRemovals: Record<string, Json> = {}
  async function write() {
    onWriting?.(true)
    try {
      return await api(
        path,
        'PATCH',
        Object.keys(protectedRemovals).length > 0
          ? { ...body, protected_translation_removals: protectedRemovals }
          : body,
      )
    } finally {
      onWriting?.(false)
    }
  }
  async function submit(): Promise<Json> {
    try {
      const result = await write()
      if (
        Array.isArray(body.changes) &&
        body.changes.some((change) => {
          const path = record(change).path
          return Array.isArray(path) && path[0] === 'source'
        })
      ) {
        const owner = path.split('?')[0].split('/').at(-1)
        window.dispatchEvent(new CustomEvent(TRANSLATION_CHANGED, { detail: { owner } }))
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
  if (owner === 'tag') {
    return 'journey'
  }
  if (owner === 'hike') {
    if (label === 'title' || label === 'hiking_locality') {
      return 'journey'
    }
    return label === 'geographic_label' ? 'geography' : 'sourceContent'
  }
  if (owner === 'location') {
    return 'route'
  }
  if (owner === 'photo') {
    return 'gallery'
  }
  if (owner === 'achievement') {
    return 'achievements'
  }

  return 'geography'
}
