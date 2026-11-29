import { createClient, type FromSchema, type NormalizeOAS } from 'fets'

import type { openapi } from '@/generated/openapi'

type Api = typeof openapi
type MapPaths =
  | '/api/hikes/ongoing'
  | '/api/hikes/{hike_id}/tracking-replay'
  | '/api/hikes/{hike_id}/planned-map'
  | '/api/hikes/{hike_id}/tracking-progress'
type MapApi = NormalizeOAS<Omit<Api, 'paths'> & { paths: Pick<Api['paths'], MapPaths> }>
type Schemas = MapApi['components']['schemas']

export type OngoingHike = FromSchema<Schemas['OngoingHikeRead']>
export type PlannedMap = FromSchema<Schemas['PlannedMap']>
export type TrackingProgress = FromSchema<Schemas['Progress']>
export type OvernightStay = FromSchema<Schemas['OvernightStayRead']>
export type OvernightPoi = FromSchema<Schemas['OvernightPoiRead']>
export type OvernightStayWrite = FromSchema<Schemas['OvernightStayWrite']>
export type TrackingReplay = FromSchema<Schemas['Replay']>
export type RouteStage = FromSchema<Schemas['StageRead']>
export type StageStatuses = NonNullable<TrackingProgress['stage_statuses']>
export type AdminStage = FromSchema<Schemas['AdminStageRead']>
export type StageOverride = FromSchema<Schemas['StageOverride']>

export function trackingClient(endpoint: string) {
  return createClient<MapApi>({ endpoint, globalParams: { cache: 'no-store' } })
}

const overnightPath = '/api/hikes/{hike_id}/overnight-stays'
type OvernightApi = NormalizeOAS<
  Omit<Api, 'paths'> & { paths: Pick<Api['paths'], typeof overnightPath> }
>

export function overnightsClient(endpoint: string) {
  const client = createClient<OvernightApi>({ endpoint, globalParams: { cache: 'no-store' } })
  return async (hikeId: string, signal?: AbortSignal): Promise<OvernightStay[]> => {
    const response = await client[overnightPath].get({ params: { hike_id: hikeId }, signal })
    if (!response.ok) {
      throw new Error('Overnight request failed')
    }
    return response.json()
  }
}
