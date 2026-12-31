import { getPlannedMap } from '@/api/hikes'
import type { Locale } from '@/i18n/routing'

// Fit a north-up route inside the 100 × 80 highlight, allowing room for the stroke.
export async function plannedOutline(id: string, locale: Locale) {
  try {
    const plan = await getPlannedMap(id, locale)
    if (plan?.hike_status !== 'planned') {
      return undefined
    }
    const [[west, south], [east, north]] = plan.bounds
    const longitudeScale = Math.cos(((south + north) * Math.PI) / 360)
    const scale = Math.min(92 / ((east - west) * longitudeScale), 72 / (north - south))
    if (!Number.isFinite(scale) || scale <= 0) {
      return undefined
    }

    let path = ''
    for (const line of plan.lines) {
      let segment = ''
      let lastX = 0
      let lastY = 0
      for (const [longitude, latitude] of line) {
        const x = 50 + (longitude - (west + east) / 2) * longitudeScale * scale
        const y = 40 - (latitude - (south + north) / 2) * scale
        if (!(x >= 0 && x <= 100 && y >= 0 && y <= 80)) {
          return undefined
        }
        // Drop points closer than the stroke width, keeping separate legs disconnected.
        if (segment && Math.hypot(x - lastX, y - lastY) < 2) {
          continue
        }
        segment += (segment ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)
        lastX = x
        lastY = y
      }
      if (segment.includes('L')) {
        path += segment
      }
    }

    return path || undefined
  } catch {
    return undefined
  }
}
