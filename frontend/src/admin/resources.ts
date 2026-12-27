import { LOGO_ACCEPT, uploadLimits } from './uploads'

import type { EntityListingResource } from './listings'
import messages from './messages/en.json'
import { openapi } from '@/generated/openapi'

export const fieldLabels: Partial<Record<string, string>> = {
  ...messages.editor.fieldNames,
  main_template_id: messages.trackCollection,
  geographic_label: messages.geographicLabel,
  time_zone: messages.overnightTimeZone,
}

export function adminFieldLabel(key: string) {
  const words = key.replaceAll('_', ' ')
  return fieldLabels[key] ?? words.charAt(0).toUpperCase() + words.slice(1)
}

export const resources = [
  {
    name: 'hikes',
    label: messages.contentResources.hikes,
    kind: 'hike',
    write: 'HikeWrite',
    source: 'HikeSourceContent',
    gallery: true,
    achievements: true,
    overnightStays: true,
    stageCompletions: true,
  },
  {
    name: 'locations',
    label: messages.contentResources.locations,
    kind: 'location',
    gallery: true,
    write: 'LocationWrite',
    source: 'LocationSource',
    image: 'logo',
    imageAccept: LOGO_ACCEPT,
    imageMaxBytes: uploadLimits.logo,
    imageLimitMessage: 'fileTooLarge' as const,
  },
  {
    name: 'achievements',
    label: messages.contentResources.achievements,
    kind: 'achievement',
    write: 'AchievementWrite',
    source: 'AchievementSource',
  },
  {
    name: 'photos',
    label: messages.contentResources.photos,
    kind: 'photo',
    write: 'PhotoWrite',
    source: 'PhotoEditorialSource',
    uploadOnly: true,
  },
  {
    name: 'page-locales',
    label: messages.pages,
    kind: 'page',
    write: 'PageWrite',
    manualLocales: true,
  },
] satisfies { name: EntityListingResource; [key: string]: unknown }[]
export type Resource = (typeof resources)[number]
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export interface Schema {
  $ref?: string
  type?: string
  title?: string
  description?: string
  format?: string
  default?: Json
  const?: Json
  enum?: Json[]
  required?: string[]
  properties?: Record<string, Schema>
  items?: Schema
  'x-unique-by'?: string
  'x-managed-translation'?: { field_type: string; long: boolean; max_length: number | null }
  anyOf?: Schema[]
  oneOf?: Schema[]
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  exclusiveMinimum?: number
  minimum?: number
  maximum?: number
}
const schemas = openapi.components.schemas as unknown as Record<string, Schema>

export function schemaFor(name: string): Schema {
  return schemas[name]
}

export function resolve(schema: Schema): Schema {
  if (schema.$ref) {
    const { $ref, ...overrides } = schema
    return { ...resolve(schemaFor($ref.split('/').at(-1) || '')), ...overrides }
  }
  return schema.enum?.length === 1 ? { ...schema, const: schema.enum[0] } : schema
}

export function nonNull(schema: Schema): Schema {
  const resolved = resolve(schema)
  return resolve(resolved.anyOf?.find((item) => item.type !== 'null') || resolved)
}

export function initialValue(schema: Schema): Json {
  const declared = resolve(schema)
  if (declared.default !== undefined) {
    return declared.default
  }
  if (declared.anyOf?.some((option) => option.type === 'null')) {
    return null
  }
  const resolved = nonNull(schema)
  if (resolved.default !== undefined) {
    return resolved.default
  }
  if (resolved.const !== undefined) {
    return resolved.const
  }
  if (resolved.properties) {
    return Object.fromEntries(
      Object.entries(resolved.properties).map(([key, value]) => [key, initialValue(value)]),
    )
  }
  if (resolved.oneOf) {
    return initialValue(resolved.oneOf[0])
  }
  if (resolved.type === 'array') {
    return []
  }

  return null
}

export function record(value: Json | undefined): Record<string, Json> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

// Preserve the current variant while hiding variants already used by another row.
export function arrayItemSchema(schema: Schema, values: Json[], index?: number): Schema {
  const original = schema.items || {}
  const items = nonNull(original)
  const key = schema['x-unique-by']
  if (!key || !items.oneOf) {
    return original
  }
  const current = index === undefined ? undefined : record(values[index])[key]
  const used = new Set(values.map((value) => record(value)[key]))

  return {
    ...items,
    oneOf: items.oneOf.filter((option) => {
      const value = resolve(resolve(option).properties?.[key] || {}).const
      return value === undefined || value === current || !used.has(value)
    }),
  }
}

const cardTypeLabels: Partial<Record<string, string>> = messages.hikeEditor.cardTypes

export function cardTypeLabel(kind: string) {
  return cardTypeLabels[kind] ?? kind.replaceAll('_', ' ')
}

export function title(value: Json) {
  const row = record(value)
  const translated = record(row.translation)
  if (row.page_key && row.locale) {
    return `${text(record(row.content).title || row.page_key)} (${text(row.locale)})`
  }

  return text(row.name || row.title || row.alt || translated.title || row.id)
}

export function writeValue(schema: Schema, value: Json): Json {
  const fields = nonNull(schema).properties
  if (!fields) {
    return value
  }
  const source = record(value)

  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => {
      let current = source[key]
      if (key === 'source') {
        current =
          source.translation && 'title' in record(source.translation) ? source.translation : source
      }
      if (key === 'location_id') {
        current = record(source.location).id || null
      }
      if (key === 'tag_ids' && Array.isArray(source.tags)) {
        current = source.tags.map((tag) => text(record(tag).id)).sort((a, b) => a.localeCompare(b))
      }

      return [key, current == null ? initialValue(field) : writeValue(field, current)]
    }),
  )
}

export function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
}

export const referenceResources: Record<string, string> = {
  location_id: 'locations',
  hike_id: 'hikes',
}

export interface ReferenceOptions {
  resource: string
  filters?: Record<string, string>
  disabled?: boolean
  label?: string
  helperText?: string
  resolveSelected?: boolean
  optionLabel?: (value: Json) => string
}

const referenceDefinitions: Partial<
  Record<string, Record<string, ReferenceOptions & { fields: Record<string, string> }>>
> = {
  LocationWrite: {
    main_template_id: {
      resource: 'track-collections',
      fields: {},
      label: messages.trackCollection,
      resolveSelected: true,
    },
  },
  HikeWrite: {
    location_id: {
      resource: 'locations',
      fields: {},
      label: messages.hikeImport.locationMode,
      resolveSelected: true,
    },
    track_collection_id: {
      resource: 'track-collections',
      fields: { location_id: 'location_id' },
      label: messages.trackCollection,
      resolveSelected: true,
      helperText: messages.trackCollectionHelp,
      optionLabel: (value) => {
        let ownerLabel
        if (record(value).hike_id) {
          ownerLabel = messages.customHikeCollection
        } else if (record(value).location_id) {
          ownerLabel = messages.trailCollection
        } else {
          ownerLabel = messages.directories.unassigned
        }

        return [
          title(value) === record(value).id ? messages.entityList.untitled : title(value),
          ownerLabel,
        ]
          .filter(Boolean)
          .join(' — ')
      },
    },
  },
}

export function referencesFor(
  resource: Resource,
  value: Json,
  id?: string,
): Record<string, ReferenceOptions> {
  const current = record(value)
  return Object.fromEntries(
    Object.entries(referenceDefinitions[resource.write] || {}).map(([key, definition]) => {
      const filters = Object.fromEntries(
        Object.entries(definition.fields).flatMap(([parameter, field]) => {
          const selected = text(current[field])
          return selected ? [[parameter, selected]] : []
        }),
      )
      let helperText = definition.helperText
      if (key === 'main_template_id' && id) {
        filters.location_id = id
        helperText = current[key]
          ? messages.geometry.templateHelp
          : messages.geometry.chooseTemplate
      }
      if (key === 'track_collection_id' && id) {
        filters.hike_id = id
      }

      return [
        key,
        {
          ...definition,
          helperText,
          filters,
          disabled:
            (key === 'track_collection_id' || key === 'main_template_id') && !filters.location_id,
        },
      ]
    }),
  )
}

interface EditorGroup {
  title: keyof typeof messages.editorSections
  label?: keyof typeof messages.editorSections
  fields: string[]
}

const editorGroups: Partial<Record<string, EditorGroup[]>> = {
  PageWrite: [
    { title: 'publication', fields: ['page_key', 'locale', 'published', 'indexable'] },
    { title: 'content', fields: ['content'] },
  ],
  HikeWrite: [
    {
      title: 'journey',
      fields: [
        'status',
        'tag_ids',
        'location_id',
        'planned_start_at',
        'planned_end_at',
        'actual_start_at',
        'actual_end_at',
      ],
    },
    {
      title: 'route',
      fields: [
        'time_zone',
        'start_point',
        'end_point',
        'start_latitude',
        'start_longitude',
        'end_latitude',
        'end_longitude',
        'track_collection_id',
        'named_route_name',
        'named_route_url',
        'start_stage',
        'end_stage',
      ],
    },
    { title: 'stoppingPoint', fields: ['stop_latitude', 'stop_longitude', 'stop_stage'] },
    { title: 'statistics', fields: ['distance_km', 'ascent_m'] },
    { title: 'sourceContent', fields: ['source'] },
    { title: 'cards', fields: ['cards'] },
  ],
  LocationWrite: [
    { title: 'sourceContent', label: 'general', fields: ['source', 'tag_ids'] },
    {
      title: 'geography',
      fields: ['kind', 'country_codes', 'main_template_id'],
    },
    {
      title: 'trail',
      fields: ['official_url'],
    },
    { title: 'season', fields: ['hiking_months', 'information_checked_at'] },
    { title: 'water', fields: ['water_sources_status', 'water_sources'] },
    {
      title: 'overnights',
      fields: [
        'overnight_options_status',
        'overnight_options',
        'overnight_restrictions_status',
        'overnight_restrictions',
      ],
    },
    { title: 'ratings', fields: ['ratings'] },
  ],
  PhotoWrite: [{ title: 'sourceContent', fields: ['source'] }],
  AchievementWrite: [
    { title: 'sourceContent', fields: ['source'] },
    { title: 'details', fields: ['hike_id', 'icon', 'sort_order'] },
  ],
}

export function fieldGroups(schema: Schema): EditorGroup[] {
  const groups = editorGroups[schema.title || '']
  if (!groups) {
    return []
  }
  const assigned = new Set(groups.flatMap((group) => group.fields))
  const remaining = Object.keys(schema.properties || {}).filter((key) => !assigned.has(key))
  if (remaining.length === 0) {
    return groups
  }

  return groups.some((group) => group.title === 'details')
    ? groups.map((group) =>
        group.title === 'details' ? { ...group, fields: [...group.fields, ...remaining] } : group,
      )
    : [...groups, { title: 'details', fields: remaining }]
}

export function orderedFields(schema: Schema) {
  return Object.entries(schema.properties || {})
}

export function valuesEqual(value: Json | undefined, baseline: Json | undefined): boolean {
  if (value === baseline) {
    return true
  }
  if (
    value === null ||
    baseline === null ||
    typeof value !== 'object' ||
    typeof baseline !== 'object'
  ) {
    return false
  }
  if (Array.isArray(value) || Array.isArray(baseline)) {
    return (
      Array.isArray(value) &&
      Array.isArray(baseline) &&
      value.length === baseline.length &&
      value.every((item, index) => valuesEqual(item, baseline[index]))
    )
  }
  const keys = Object.keys(value)

  return (
    keys.length === Object.keys(baseline).length &&
    keys.every((key) => Object.hasOwn(baseline, key) && valuesEqual(value[key], baseline[key]))
  )
}

export const fieldWidgets: Partial<Record<string, 'months' | 'rating'>> = {
  hiking_months: 'months',
  facilities: 'rating',
  maintenance: 'rating',
  resupplies: 'rating',
  public_transport: 'rating',
  difficulty: 'rating',
}

export const gallerySection = { title: 'gallery' } as const

export const galleryTextFields = {
  alt: { label: 'galleryDescription', maxLength: 1000 },
  caption: { label: 'galleryCaptionField', maxLength: 5000 },
} as const

export const achievementSection = { title: 'achievements' } as const
export const achievementTextFields = {
  title: {
    label: 'achievementTitle',
    maxLength: nonNull(schemaFor('AchievementSource').properties?.title || {}).maxLength,
  },
  description: {
    label: 'achievementDescription',
    maxLength: nonNull(schemaFor('AchievementSource').properties?.description || {}).maxLength,
  },
} as const

const overnightProperties = schemaFor('OvernightStayWrite').properties ?? {}
const coordinateBounds = (key: string) => ({
  min: nonNull(overnightProperties[key]).minimum,
  max: nonNull(overnightProperties[key]).maximum,
})

export const overnightEditor = {
  path: (hikeId: string) => `hikes/${hikeId}/overnight-stays`,
  types: openapi.components.schemas.AccommodationType.enum,
  nameLength: nonNull(overnightProperties.name).maxLength,
  maxDates: nonNull(overnightProperties.overnight_dates).maxItems,
  bounds: {
    latitude: coordinateBounds('latitude'),
    longitude: coordinateBounds('longitude'),
  },
}

export function editorSchema(resource: Resource): Schema {
  const schema = schemaFor(resource.write)
  if (resource.manualLocales) {
    const properties = { ...schema.properties }
    delete properties.published

    return { ...schema, properties }
  }

  return schema
}
