import type { FromSchema, NormalizeOAS } from 'fets'

import { api } from './client'
import messages from './messages/en.json'
import type { Json } from './resources'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']

export type TagSummary = FromSchema<Schemas['TagSummary']>
export type TagOption = FromSchema<Schemas['TagOption']>
export type TagGroupSummary = FromSchema<Schemas['TagGroupSummary']>
export type RegistryListingRow = FromSchema<Schemas['RegistryListingRow']>
export type TagPage<T> = { items: T[]; total: number }
export type TagDefinition = FromSchema<Schemas['TagDefinition']>
export type TagGroup = FromSchema<Schemas['TagGroupDefinition']>
export type TagRegistry = FromSchema<Schemas['TagRegistryRead']>
export type TagDeletionPreview = FromSchema<Schemas['TagDeletionPreview']>
export type TagUsageSummary = FromSchema<Schemas['TagUsageSummary']>
export type TagUsage = FromSchema<Schemas['TagUsage']>
export type TagEntity = FromSchema<Schemas['TagEntity']>
export type TagScope = TagEntity[] | null
export type MembershipAvailability = FromSchema<Schemas['MembershipAvailability']>
export type RegistryItem = FromSchema<Schemas['RegistryItem']>

export const tagTypes = ['hike', 'trail', 'hiking_area'] as const
const labels = messages.tags
export const TAGS_ENDPOINT = 'admin/tags'

export async function tagApi<T>(
  path = '',
  method = 'GET',
  body?: Json,
  signal?: AbortSignal,
): Promise<T> {
  const result = await api(TAGS_ENDPOINT + path, method, body, signal)
  return result as T
}

export function readTagRegistry(signal: AbortSignal) {
  return tagApi<TagRegistry>('', 'GET', undefined, signal)
}

export function tagNameSearch(value: string) {
  return value.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().trim()
}

export function scopeLabel(value: TagScope) {
  return value ? value.map((kind) => labels.types[kind]).join(', ') : labels.allTypes
}
