import { fieldApplies, variantApplies, type FieldContext } from './fieldConditions'
import { hikeSectionState, incompleteHikeCoordinates } from './hikeWorkflow'
import messages from './messages/en.json'
import { fieldAt, ownsField } from './persistence'
import {
  fieldGroups,
  nonNull,
  record,
  resolve,
  schemaFor,
  valuesEqual,
  type Json,
  type Resource,
  type Schema,
} from './resources'

export type Readiness = Exclude<keyof typeof messages.editor.readiness, 'missingTranslations'>
type ReadinessBadge = Readiness | 'missingTranslations'
export type TranslationGap = 'required' | 'optional'
export interface SectionInfo {
  dirty?: boolean
  id: string
  title: string
  progress: Readiness
  required?: boolean
  optionalTranslationsMissing?: boolean
  summary?: string
  disabled?: boolean
}

export type NumberedSection = SectionInfo & { number: number }

export function sectionReadinessBadges({
  progress,
  required,
  optionalTranslationsMissing,
}: Pick<SectionInfo, 'progress' | 'required' | 'optionalTranslationsMissing'>):
  [Readiness] | [Readiness, 'missingTranslations'] {
  if (optionalTranslationsMissing && (progress === 'ready' || progress === 'optional')) {
    return [required ? progress : 'optional', 'missingTranslations']
  }
  return [progress]
}

export function readinessBadgeTone(badge: ReadinessBadge) {
  if (badge === 'missingTranslations') {
    return 'missing'
  }
  return badge === 'action' || badge === 'unknown' ? 'optional' : badge
}

function present(value: Json | undefined): boolean {
  if (Array.isArray(value)) {
    return value.length > 0
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => present(item))
  }

  return value != null && (typeof value !== 'string' || value.trim() !== '')
}

function sectionFieldHasData(schema: Schema, value: Json | undefined): boolean {
  const declared = resolve(schema)
  if (declared.const !== undefined || valuesEqual(value, declared.default)) {
    return false
  }
  const shape = nonNull(declared)
  if (shape.properties) {
    return Object.entries(shape.properties).some(([key, field]) =>
      sectionFieldHasData(field, record(value)[key]),
    )
  }

  return present(value)
}

export function fieldScopeHasData(schema: Schema, value: Json, fields: string[]) {
  const context = { schema: schema.title ?? '', value }
  return fields.some((name) => {
    const path = name.split('.')
    if (!fieldApplies(schema, path[0], value, context)) {
      return false
    }
    const field = path.reduce((parent, key) => nonNull(parent).properties?.[key] ?? {}, schema)

    return sectionFieldHasData(field, fieldAt(value, path))
  })
}

function translationFields(schema: Schema): string[] {
  const field = nonNull(schema)
  const managed = resolve(schema)['x-managed-translation']

  return managed
    ? [managed.field_type]
    : [
        ...Object.values(field.properties ?? {}),
        ...(field.oneOf ?? []),
        ...(field.items ? [field.items] : []),
      ].flatMap((child) => translationFields(child))
}

function missingValuePaths(
  schema: Schema,
  value: Json | undefined,
  path: string,
  context: FieldContext,
  required: boolean,
  purpose: 'readiness' | 'storage',
): string[] {
  const forStorage = purpose === 'storage'
  const shape = nonNull(schema)
  if (forStorage && Array.isArray(value) && value.length < (shape.minItems ?? 0)) {
    return [path]
  }
  if (!required && !sectionFieldHasData(schema, value)) {
    return []
  }
  if (shape.items && Array.isArray(value) && value.length > 0) {
    const itemSchema = shape.items
    return value.flatMap((item, index) =>
      missingValuePaths(itemSchema, item, path + '.' + String(index), context, true, purpose),
    )
  }
  if (shape.oneOf) {
    const type = record(value).type
    const options = shape.oneOf.filter((option) => variantApplies(option, context))
    const selected =
      options.find((option) => resolve(resolve(option).properties?.type ?? {}).const === type) ??
      options.at(0)

    return selected ? missingValuePaths(selected, value, path, context, required, purpose) : []
  }
  if (!shape.properties) {
    if (
      forStorage &&
      ((value === null && resolve(schema).anyOf?.some((variant) => variant.type === 'null')) ||
        (value === '' &&
          shape.type === 'string' &&
          !shape.minLength &&
          !shape.format &&
          !shape.enum))
    ) {
      return []
    }
    return required && !present(value) ? [path] : []
  }

  return Object.entries(shape.properties)
    .filter(
      ([key, field]) =>
        fieldApplies(shape, key, value ?? null, context) && resolve(field).const === undefined,
    )
    .flatMap(([key, field]) =>
      missingValuePaths(
        field,
        record(value)[key],
        path + '.' + key,
        context,
        shape.required?.includes(key) ?? false,
        purpose,
      ),
    )
}

export function missingSectionInputs(
  schema: Schema,
  value: Json,
  fields: string[],
  draftStorage: boolean,
) {
  const context = { schema: schema.title ?? '', value }
  const storage =
    draftStorage && schema.title === 'PageWrite' ? schemaFor('PageDraftWrite') : schema
  const current = record(value)
  const missing = Object.entries(storage.properties ?? {})
    .filter(([key]) => ownsField(fields, [key]) && fieldApplies(schema, key, value, context))
    .flatMap(([key, field]) =>
      missingValuePaths(
        field,
        current[key],
        key,
        context,
        storage.required?.includes(key) ?? false,
        'storage',
      ),
    )
    .filter((path) => !(draftStorage && schema.title === 'HikeWrite' && path === 'english.title'))
  if (schema.title === 'HikeWrite') {
    missing.push(
      ...incompleteHikeCoordinates(current),
      ...(hikeSectionState('route', current)?.missingFields ?? []),
    )
  }

  return missing.filter((path) => ownsField(fields, path.split('.')))
}

interface FieldSection extends SectionInfo {
  missingFields?: string[]
  fields: string[]
  group: ReturnType<typeof fieldGroups>[number]
}

export function isFieldSection<T extends SectionInfo>(section: T): section is T & FieldSection {
  return 'group' in section && 'fields' in section
}

export function editorFieldSections(
  schema: Schema,
  value: Json,
  translations: Partial<Record<string, TranslationGap>> = {},
): FieldSection[] {
  const current = record(value)
  const hike = schema.title === 'HikeWrite'
  const context = { schema: schema.title ?? '', value }

  return fieldGroups(schema).flatMap<FieldSection>((group) => {
    const keys = group.fields.filter((key) => schema.properties?.[key])
    if (keys.length === 0) {
      return []
    }
    const fields = keys.filter((key) => fieldApplies(schema, key, value, context))
    const title = messages.editorSections[group.label ?? group.title]
    if (fields.length === 0) {
      let emptySummary
      if (schema.title === 'PageWrite' && group.title === 'content') {
        emptySummary = messages.editor.choosePage
      } else if (group.title === 'stoppingPoint') {
        emptySummary = messages.editor.stoppingReason
      } else {
        emptySummary = messages.editor.noFields
      }

      return [
        {
          group,
          fields,
          id: group.title,
          title,
          progress:
            schema.title === 'PageWrite' && group.title === 'content'
              ? 'unavailable'
              : 'inapplicable',
          disabled: true,
          summary: emptySummary,
        },
      ]
    }
    const required = fields.some((key) => schema.required?.includes(key))
    const missingFields = fields.flatMap((key) =>
      missingValuePaths(
        schema.properties?.[key] ?? {},
        current[key],
        key,
        context,
        schema.required?.includes(key) ?? false,
        'readiness',
      ),
    )
    const workflow = hike ? hikeSectionState(group.title, current) : undefined
    missingFields.push(...(workflow?.missingFields ?? []))
    const gaps = fields.flatMap((key) =>
      translationFields(schema.properties?.[key] ?? {}).map((field) => translations[field]),
    )
    const hasData = fields.some((key) =>
      sectionFieldHasData(schema.properties?.[key] ?? {}, current[key]),
    )
    const progress =
      missingFields.length > 0 || gaps.includes('required')
        ? 'missing'
        : (workflow?.progress ?? (required || hasData ? 'ready' : 'optional'))

    return [
      {
        group,
        fields,
        id: group.title,
        title,
        ...workflow,
        progress,
        required,
        missingFields,
        optionalTranslationsMissing: gaps.includes('optional'),
      },
    ]
  })
}

export function editorStructure(resource: Resource, groups: SectionInfo[]): SectionInfo[] {
  const hike = resource.kind === 'hike'
  const sections = [...groups]
  function add(id: string, title: string, progress: Readiness = 'unknown') {
    sections.push({ id, title, progress })
  }
  if (hike) {
    add('supplementary', messages.editor.importData, 'optional')
  }
  if (resource.image) {
    add('image', messages.editor.logo)
  }
  if (resource.overnightStays) {
    add('overnight-stays', messages.editor.recordedStays)
  }
  if (resource.stageCompletions) {
    add('stage-completion', messages.stageCompletions.title)
  }
  if (resource.gallery) {
    add('gallery', messages.gallery)
  }
  if (resource.achievements) {
    add('achievements', messages.achievements)
  }

  return sections
}
