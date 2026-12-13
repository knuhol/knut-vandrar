import type { FromSchema, NormalizeOAS } from 'fets'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']

export type FieldWorkspaceRead = FromSchema<Schemas['FieldWorkspace']>
export type OngoingFieldHike = FromSchema<Schemas['OngoingFieldHike']>
export type FieldNight = FromSchema<Schemas['FieldNight']>
export type FieldPoi = FromSchema<Schemas['FieldPoi']>
export type FieldNightReview = FromSchema<Schemas['FieldNightReview']>

export const FIELD_PATH = 'admin/field'
