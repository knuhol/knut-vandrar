import {
  overnightsClient,
  trackingClient,
  type OvernightStay,
  type PlannedMap,
  type TrackingProgress,
  type TrackingReplay,
} from '@/api/tracking'
import { publicConfig } from '@/config/public'
import type { ReplayState } from '@/hiking/replay'

const publicClient = trackingClient(publicConfig.apiBaseUrl)
const draftClient = trackingClient(publicConfig.apiBaseUrl, true)
const getPublicOvernights = overnightsClient(publicConfig.apiBaseUrl)
const getDraftOvernights = overnightsClient(publicConfig.apiBaseUrl, true)

export interface TrackingSnapshot {
  route?: PlannedMap
  progress?: TrackingProgress
  liveStays: OvernightStay[]
  replayStays: OvernightStay[]
  session?: ReplayState
  effectiveTime?: number
  trackingEnded: boolean
  historicalEnded: boolean
}

export type PublishTracking = (changes: Partial<TrackingSnapshot>) => void

interface TrackingRequest {
  hikeId: string
  locale: string
  signal: AbortSignal
}

interface LiveRequest extends TrackingRequest {
  privateMap: boolean
  operational: boolean
  routeRevision?: string
}

/** A session or stay update can still be useful when the geometry is unavailable. */
export async function refreshLive(request: LiveRequest, publish: PublishTracking) {
  const { hikeId, locale, signal, operational, privateMap } = request
  const getOvernights = privateMap ? getDraftOvernights : getPublicOvernights
  const client = privateMap ? draftClient : publicClient
  const options = { params: { hike_id: hikeId }, query: { locale }, signal }

  const staysRequest = getOvernights(hikeId, signal, locale).catch(() => undefined)
  const sessionRequest = operational ? readSession(request) : undefined

  const progressResponse = await client['/api/hikes/{hike_id}/tracking-progress'].get(options)
  const sessionResponse = await sessionRequest
  let session: ReplayState | undefined
  if (sessionResponse?.ok) {
    session = (await sessionResponse.json()) as ReplayState
  }

  const stays = await staysRequest
  signal.throwIfAborted()

  if (stays) {
    publish({ liveStays: stays })
  }

  if (session) {
    publish({ session, effectiveTime: Date.parse(session.time) })
  } else if (sessionResponse?.status === 404) {
    publish({ session: undefined })
  }

  if (progressResponse.status === 404) {
    // An active operational replay may recover missing geometry on its next poll.
    if (session) {
      return
    }

    const route = await readPlannedMap(request, 'final')
    signal.throwIfAborted()

    publish({ route, progress: undefined, trackingEnded: true })

    return
  }

  if (!progressResponse.ok) {
    throw new Error('Tracking request failed')
  }

  const progress = await progressResponse.json()
  await publishProgress(request, progress, publish)
}

export async function refreshHistorical(
  request: TrackingRequest,
  timeMs: number,
  endMs: number,
  publish: PublishTracking,
) {
  const { hikeId, locale, signal } = request
  const query = new URLSearchParams({ at: new Date(timeMs).toISOString(), locale })
  const response = await fetch(
    `/api/hikes/${encodeURIComponent(hikeId)}/replay?${query.toString()}`,
    { signal, cache: 'no-store' },
  )

  if (!response.ok) {
    throw new Error('Tracking request failed')
  }

  const replay = (await response.json()) as TrackingReplay
  signal.throwIfAborted()

  const historicalEnded = timeMs === endMs
  publish({
    progress: replay.progress,
    replayStays: replay.overnight_stays,
    effectiveTime: timeMs,
    historicalEnded,
  })

  return historicalEnded
}

function readSession({ hikeId, locale, signal }: TrackingRequest) {
  return fetch(
    `/api/admin/backend/hikes/${encodeURIComponent(hikeId)}/operational-replay?${new URLSearchParams({ locale })}`,
    { signal, cache: 'no-store' },
  ).catch(() => undefined)
}

async function publishProgress(
  request: LiveRequest,
  progress: TrackingProgress,
  publish: PublishTracking,
) {
  const { signal, routeRevision, operational } = request
  signal.throwIfAborted()

  if (!progress.revision) {
    publish({ route: undefined })
  } else if (progress.revision !== routeRevision) {
    const route = await readPlannedMap(request, 'replacement')
    signal.throwIfAborted()

    if (!route) {
      publish({ route: undefined, progress: undefined })
      return
    }

    publish({ route })
  }

  publish(operational ? { progress } : { progress, effectiveTime: Date.now() })
}

/** Only a final read treats a missing map as permanent. A replacement 404 must retry. */
async function readPlannedMap(request: LiveRequest, purpose: 'replacement' | 'final') {
  const { hikeId, locale, signal, privateMap } = request
  const client = privateMap ? draftClient : publicClient
  const response = await client['/api/hikes/{hike_id}/planned-map'].get({
    params: { hike_id: hikeId },
    query: { locale },
    signal,
  })

  if (response.status === 200) {
    return response.json()
  }

  const missingFinalMap = purpose === 'final' && response.status === 404
  if (response.status === 204 || missingFinalMap) {
    return undefined
  }

  throw new Error(
    purpose === 'final' ? 'Could not refresh the final map' : 'Tracking request failed',
  )
}
