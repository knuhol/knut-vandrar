import { fieldApplies, variantApplies, type FieldContext } from './fieldConditions'
import { hikeSectionState } from './hikeWorkflow'
import messages from './messages/en.json'
import {
  fieldGroups,
  nonNull,
  record,
  resolve,
  supportsTranslations,
  type Json,
  type Resource,
  type Schema,
} from './resources'

export type Readiness = keyof typeof messages.editor.readiness
export interface SectionInfo {
  dirty?: boolean
  id: string
  title: string
  progress: Readiness
  summary?: string
  disabled?: boolean
}

export type NumberedSection = SectionInfo & { number: number }

function present(value: Json | undefined): boolean {
  if (Array.isArray(value)) {
    return value.length > 0
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => present(item))
  }
  return value != null && (typeof value !== 'string' || value.trim() !== '')
}

function requiredValues(
  schema: Schema,
  value: Json | undefined,
  path: string,
  context: FieldContext,
): { value: Json | undefined; path: string }[] {
  const shape = nonNull(schema)
  if (shape.oneOf) {
    const type = record(value).type
    const options = shape.oneOf.filter((option) => variantApplies(option, context))
    const selected =
      options.find((option) => resolve(resolve(option).properties?.type ?? {}).const === type) ??
      options.at(0)
    return selected ? requiredValues(selected, value, path, context) : []
  }
  if (!shape.properties) {
    return [{ value, path }]
  }
  return (shape.required ?? [])
    .filter((key) => resolve(shape.properties?.[key] ?? {}).const === undefined)
    .flatMap((key) =>
      requiredValues(shape.properties?.[key] ?? {}, record(value)[key], path + '.' + key, context),
    )
}

interface FieldSection extends SectionInfo {
  missingFields?: string[]
  fields: string[]
  group: ReturnType<typeof fieldGroups>[number]
}

export function isFieldSection<T extends SectionInfo>(section: T): section is T & FieldSection {
  return 'group' in section && 'fields' in section
}

export function editorFieldSections(schema: Schema, value: Json): FieldSection[] {
  const current = record(value)
  const hike = schema.title === 'HikeWrite'
  return fieldGroups(schema).flatMap<FieldSection>((group) => {
    const keys = group.fields.filter((key) => schema.properties?.[key])
    if (keys.length === 0) {
      return []
    }
    const fields = keys.filter((key) =>
      fieldApplies(schema, key, value, { schema: schema.title ?? '', value }),
    )
    const title = messages.editorSections[group.title]
    if (fields.length === 0) {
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
          summary:
            schema.title === 'PageWrite' && group.title === 'content'
              ? messages.editor.choosePage
              : group.title === 'stoppingPoint'
                ? messages.editor.stoppingReason
                : messages.editor.noFields,
        },
      ]
    }
    const required = fields
      .filter((key) => schema.required?.includes(key))
      .flatMap((key) =>
        requiredValues(schema.properties?.[key] ?? {}, current[key], key, {
          schema: schema.title ?? '',
          value,
        }),
      )
    const filled = required.filter((item) => present(item.value)).length
    const workflow = hike ? hikeSectionState(group.title, current) : undefined
    const progress =
      required.length > 0
        ? filled === required.length
          ? 'ready'
          : filled
            ? 'incomplete'
            : 'missing'
        : 'optional'
    const missingFields = required.filter((item) => !present(item.value)).map((item) => item.path)
    if (workflow && 'missingFields' in workflow && workflow.missingFields) {
      missingFields.push(...workflow.missingFields)
    }
    return [{ group, fields, id: group.title, title, progress, ...workflow, missingFields }]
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
    add('image', hike ? messages.editor.cover : messages.editor.logo)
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
  if (!hike && supportsTranslations(resource)) {
    add('translations', messages.translations)
  }
  return sections
}
