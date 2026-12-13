export function trackingPointFreshness(minutes: number | undefined, interval: number | undefined) {
  const ratio = interval && minutes !== undefined ? minutes / interval : 0
  if (ratio > 2) {
    return 'stale'
  }

  if (ratio > 1.5) {
    return 'overdue'
  }

  return 'recent'
}
