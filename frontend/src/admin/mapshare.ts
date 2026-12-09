import type { FromSchema, NormalizeOAS } from 'fets'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']

export type MapShareSettingsRead = FromSchema<Schemas['MapShareConfigurationRead']>
export type MapShareOperations = FromSchema<Schemas['MapShareOperations']>
export type MapShareConnection = FromSchema<Schemas['MapShareConnection']>
export type DiscoveryState = MapShareOperations['discovery']

export const mapsharePath = 'settings/mapshare'
