import { collectionDates } from '@/hiking/collection'
import type { CollectionHike } from '@/api/hikes'

const dates = (start_at: string | null, time_zone: string | null = null) =>
  collectionDates({ start_at, end_at: null, time_zone } as CollectionHike)

test.each([
  ['2026-01-10', 'winter'],
  ['2026-02-28', 'winter'],
  ['2026-03-01', 'spring'],
  ['2026-05-31', 'spring'],
  ['2026-06-01', 'summer'],
  ['2026-08-31', 'summer'],
  ['2026-09-01', 'autumn'],
  ['2026-11-30', 'autumn'],
  ['2026-12-01', 'winter'],
])('%s uses the %s calendar season', (date, season) => {
  expect(dates(`${date}T12:00:00Z`)).toEqual({ seasons: [season], year: 2026 })
})

test('uses the hike or site timezone to find a year boundary', () => {
  const instant = '2026-12-31T23:30:00Z'
  expect(dates(instant)).toEqual({ seasons: ['winter'], year: 2027 })
  expect(dates(instant, 'America/Vancouver')).toEqual({ seasons: ['winter'], year: 2026 })
})

test('omits dates when the entire period is unknown', () => {
  expect(dates(null)).toEqual({ seasons: [], year: undefined })
})
