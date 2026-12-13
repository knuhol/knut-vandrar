import type { PlannedMap, TrackingProgress } from '@/api/tracking'

export const route: PlannedMap = {
  revision: 'example',
  lines: [
    [
      [15, 59],
      [15.04, 59],
    ],
  ],
  bounds: [
    [15, 59],
    [15.04, 59],
  ],
  start: [15, 59],
  finish: [15.04, 59],
  labels: {},
  circular: false,
  total: 2000,
  style: {},
  overlay: {
    routeColorToken: 'orange',
    outlineColorToken: 'paper',
    startColorToken: 'forest',
    routeWidth: 4,
    outlineWidth: 7,
    markerRadius: 7,
    markerStrokeWidth: 3,
  },
  tokens: {},
}

export function progress(value: number, lon: number): TrackingProgress {
  return {
    status: 'active',
    revision: route.revision,
    completed: value,
    remaining: route.total - value,
    percentage: value / 20,
    backtracked: 0,
    position: {
      coordinates: [lon, 59],
      line: 0,
      edge: 0,
      distance: value,
      offset: 0,
      recorded_at: '2026-09-17T10:30:00Z',
    },
  }
}
