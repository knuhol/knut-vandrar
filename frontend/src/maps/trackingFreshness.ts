export function trackingPointFreshness(minutes: number | undefined, interval: number | undefined) {
  const ratio = interval && minutes !== undefined ? minutes / interval : 0
  return ratio > 2 ? 'stale' : ratio > 1.5 ? 'overdue' : 'recent'
}
