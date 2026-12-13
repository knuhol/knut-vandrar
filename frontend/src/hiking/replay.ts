import {
  IconChevronsLeft,
  IconChevronsRight,
  IconFlask,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
} from '@tabler/icons-react'
import type { FromSchema, NormalizeOAS } from 'fets'
import type { openapi } from '@/generated/openapi'

type Schemas = NormalizeOAS<typeof openapi>['components']['schemas']
export type ReplayState = FromSchema<Schemas['ReplayState']>
export type ReplaySource = FromSchema<Schemas['ReplaySource']>
export type ReplayAction = FromSchema<Schemas['ReplayControl']>['action']

export const replayIcons = {
  pause: IconPlayerPause,
  resume: IconPlayerPlay,
  slower: IconChevronsLeft,
  faster: IconChevronsRight,
  stop: IconPlayerStop,
  developer: IconFlask,
}
export const replaySpeeds = [5, 15, 30, 60, 120, 360] as const
export const DEFAULT_REPLAY_SPEED = 60
export const REPLAY_REFRESH_MS = 1000

interface ReplayClock {
  at: number
  anchored: number | null
  speed: number
}

export function replayTime(clock: ReplayClock, end: number, now: number) {
  return Math.min(
    end,
    clock.at + (clock.anchored === null ? 0 : (now - clock.anchored) * clock.speed * 60),
  )
}

export function replaySpeed(speed: number, direction: 'slower' | 'faster') {
  const index =
    replaySpeeds.findIndex((value) => value === speed) + (direction === 'faster' ? 1 : -1)
  return replaySpeeds[Math.max(0, Math.min(replaySpeeds.length - 1, index))]
}

export function replayPath(hikeId: string) {
  return `admin/replay/${encodeURIComponent(hikeId)}/control`
}
