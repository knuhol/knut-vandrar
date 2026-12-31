import { selectHighlights, publicRows } from '@/app/[locale]/homeContent'
import { resolveFilm, featuredFilm } from '@/config/featuredFilm'
import {
  collectionDates,
  groupHikesByDeparture,
  orderMapChooser,
  overviewMarkerLabel,
  sortHikeCollection,
} from '@/hiking/collection'
import type { CollectionHike } from '@/api/hikes'
import { markerClusters } from '@/app/[locale]/hikes/components/HikeOverviewMap/clusters'
import { collectionBounds } from '@/app/[locale]/hikes/components/HikeOverviewMap/camera'
import { chooserPlacement } from '@/app/[locale]/hikes/components/HikeOverviewMap/chooserPlacement'
import {
  transitionMarkers,
  type MarkerGroup,
} from '@/app/[locale]/hikes/components/HikeOverviewMap/markerTransitions'

function hike(id: string, overrides: Partial<CollectionHike> = {}): CollectionHike {
  return {
    id,
    published: true,
    status: 'completed',
    category: 'multi_day',
    title: id,
    slug: id,
    geographic_label: null,
    location_name: null,
    country_codes: [],
    start: null,
    end: null,
    start_name: null,
    end_name: null,
    start_at: '2025-12-30T12:00:00Z',
    end_at: '2026-01-03T12:00:00Z',
    actual_end_at: '2026-01-03T12:00:00Z',
    time_zone: 'Europe/Stockholm',
    duration_minutes: null,
    distance_km: null,
    cover_sources: null,
    ...overrides,
  }
}

test.each(['day', 'multi_day', 'long_distance', null] as const)(
  'uses the overview marker label priority for category %s',
  (category) => {
    const entry = hike('Two ways to the falls', {
      category,
      hiking_locality: 'Njupeskär',
      location_name: 'Fulufjället National Park',
      start_name: 'Njupeskär entrance',
      geographic_label: 'Dalarna',
    })
    const label = (overrides: Partial<CollectionHike>) =>
      overviewMarkerLabel({ ...entry, ...overrides }, 'Two ways to the falls')
    expect(label({})).toBe('Njupeskär')
    expect(label({ hiking_locality: ' ' })).toBe('Fulufjället National Park')
    const noPlace = { hiking_locality: null, location_name: null }
    expect(label(noPlace)).toBe('Njupeskär entrance')
    expect(label({ ...noPlace, start_name: '' })).toBe('Dalarna')
    expect(label({ ...noPlace, start_name: null, geographic_label: null })).toBe(
      'Two ways to the falls',
    )
  },
)

test('groups plans by local departure year and keeps the homepage selection flat', () => {
  const plan = (id: string, start_at: string | null) => hike(id, { status: 'planned', start_at })
  const december = plan('december', '2026-12-31T20:00:00Z')
  const newYear = plan('new year', '2026-12-31T23:15:00Z')
  const february = plan('february', '2027-02-01T10:00:00Z')
  const undated = plan('undated', null)
  const { plannedGroups, upcoming } = sortHikeCollection([undated, february, newYear, december])

  expect(plannedGroups).toEqual([
    [2026, [december]],
    [2027, [newYear, february]],
    [null, [undated]],
  ])
  expect(upcoming).toEqual([december, newYear, february])
})

test('groups dated and undated draft records without adding drafts to the public groups', () => {
  const dated = hike('draft next year', { published: false, start_at: '2026-12-31T23:15:00Z' })
  const undated = hike('draft without dates', { published: false, start_at: null, end_at: null })
  expect(groupHikesByDeparture([undated, dated])).toEqual([
    [2027, [dated]],
    [null, [undated]],
  ])
  expect(sortHikeCollection([undated, dated]).groups).toEqual([])
})

test('keeps the chooser inside the viewport and points towards an off-centre cluster', () => {
  const viewport = { left: 8, top: 8, right: 367, bottom: 804 }
  const nearTop = { left: 16, right: 60, top: 40, bottom: 84 }
  const placement = chooserPlacement(viewport, nearTop, 304, 400, 12)
  expect(placement).toMatchObject({
    side: 'below',
    left: 8,
    top: 96,
    width: 304,
    tipX: 30,
    tipY: 0,
    angle: -Math.PI / 2,
  })
  const atEdge = { left: -18, right: 26, top: 40, bottom: 84 }
  const offset = chooserPlacement(viewport, atEdge, 304, 400, 12)
  expect(offset).toMatchObject({ side: 'below', tipX: 12 })
  expect(offset?.angle).toBeLessThan(-Math.PI / 2)
})

test('orders chooser entries by category and lifecycle dates, with missing dates last', () => {
  const entries = [
    hike('older', { category: 'long_distance', actual_end_at: '2021-08-03T00:00:00Z' }),
    hike('unknown', { category: null }),
    hike('day', { category: 'day' }),
    hike('undated', { category: 'long_distance', actual_end_at: null }),
    hike('now', { category: 'long_distance', status: 'ongoing' }),
    hike('newer', { category: 'long_distance', actual_end_at: '2022-08-03T00:00:00Z' }),
    hike('planned-later', { status: 'planned', start_at: '2027-08-03T00:00:00Z' }),
    hike('planned-undated', { status: 'planned', start_at: null }),
    hike('planned-sooner', { status: 'planned', start_at: '2027-05-03T00:00:00Z' }),
  ]
  expect(orderMapChooser(entries).map(({ id }) => id)).toEqual([
    'now',
    'newer',
    'older',
    'undated',
    'planned-sooner',
    'planned-later',
    'planned-undated',
    'day',
    'unknown',
  ])
})

test('orders completed and ended-early hikes by actual end date, including local year boundaries', () => {
  const prior = hike('prior', { actual_end_at: '2025-10-10T12:00:00Z' })
  const crossYear = hike('cross-year', { actual_end_at: '2025-12-31T23:30:00Z', status: 'aborted' })
  const recent = hike('recent')
  const undated = hike('undated', { actual_end_at: null })
  expect(sortHikeCollection([undated, prior, crossYear, recent]).groups).toEqual([
    [2026, [recent, crossYear]],
    [2025, [prior]],
    [null, [undated]],
  ])
})

test('limits homepage plans and picks one latest dated history item in each approved category', () => {
  const planned = (id: string, start_at: string | null) => hike(id, { status: 'planned', start_at })
  const plans = [
    planned('unknown', null),
    planned('late', '2026-09-11T12:00:00Z'),
    planned('earliest', '2026-04-03T12:00:00Z'),
    planned('middle', '2026-05-01T12:00:00Z'),
  ]
  const day = hike('day', { category: 'day' })
  const manyDays = hike('multi')
  const long = hike('long', { category: 'long_distance' })
  const draft = hike('draft', {
    published: false,
    category: 'day',
    actual_end_at: '2027-01-01T00:00:00Z',
  })
  const active = hike('active', { status: 'ongoing' })
  const collection = sortHikeCollection([day, manyDays, long, draft, active, ...plans])
  expect(collection.upcoming.map(({ id }) => id)).toEqual(['earliest', 'middle', 'late'])
  expect(collection.planned.at(-1)).toEqual(plans[0])
  expect(collection.selected).toEqual([long, manyDays, day])
  expect(collection.groups.flatMap(([, hikes]) => hikes)).not.toContain(active)
  expect(sortHikeCollection([day]).selected).toEqual([day])
})

test('uses the supplied category even when display distance or rounded duration would suggest another', () => {
  const unknown = hike('undetermined', { category: null, distance_km: 100, duration_minutes: 7200 })
  const day = hike('short', { category: 'day', distance_km: 100, duration_minutes: 1 })
  const long = hike('long', {
    category: 'long_distance',
    distance_km: null,
    duration_minutes: 7201,
  })
  const { groups, selected } = sortHikeCollection([unknown, day, long])

  expect(selected).toEqual([long, day])
  expect(groups.flatMap(([, hikes]) => hikes)).toContain(unknown)
  expect(orderMapChooser([unknown, day, long])).toEqual([long, day, unknown])
})

test('represents known seasons in order across years and uses any known date', () => {
  expect(
    collectionDates(
      hike('dates', { start_at: '2025-10-01T12:00:00Z', end_at: '2026-06-01T12:00:00Z' }),
    ),
  ).toEqual({
    seasons: ['autumn', 'winter', 'spring', 'summer'],
    year: 2026,
  })
  expect(collectionDates(hike('partial', { start_at: null }))).toEqual({
    seasons: ['winter'],
    year: 2026,
  })
})

test('clusters full marker footprints and merges overlapping cluster buttons', () => {
  const size = { width: 100, height: 85, cluster: 44, gap: 6 }
  const points = [
    { item: 'a', x: 100, y: 120 },
    { item: 'b', x: 190, y: 42 },
    { item: 'c', x: 190, y: 42 },
    { item: 'far', x: 390, y: 42 },
  ]
  expect(markerClusters(points, size).map(({ items }) => items)).toEqual([['a', 'b', 'c'], ['far']])
  expect(
    markerClusters(
      points.map((point) => ({ ...point, x: point.x * 2 })),
      size,
    ).map(({ items }) => items),
  ).toEqual([['a'], ['b', 'c'], ['far']])
})

test('animates splits and merges between related groups without moving unrelated markers', () => {
  const grouped: MarkerGroup<{ id: string }> = {
    key: 'a_b',
    center: [10, 12],
    items: [{ id: 'a' }, { id: 'b' }],
  }
  const left: MarkerGroup<{ id: string }> = { key: 'a', center: [8, 12], items: [{ id: 'a' }] }
  const right: MarkerGroup<{ id: string }> = { key: 'b', center: [12, 12], items: [{ id: 'b' }] }
  const distant: MarkerGroup<{ id: string }> = { key: 'd', center: [30, 12], items: [{ id: 'd' }] }

  const split = transitionMarkers([grouped, distant], [left, right, distant])
  expect(split.map(({ key, motion }) => [key, motion?.phase, motion?.anchor])).toEqual([
    ['a_b', 'leaving', grouped.center],
    ['a', 'entering', grouped.center],
    ['b', 'entering', grouped.center],
    ['d', undefined, undefined],
  ])

  // Reverse before the split has finished. The original cluster becomes interactive again.
  const merged = transitionMarkers(split, [grouped, distant])
  expect(merged.map(({ key, motion }) => [key, motion?.phase, motion?.anchor])).toEqual([
    ['a', 'leaving', grouped.center],
    ['b', 'leaving', grouped.center],
    ['a_b', 'entering', grouped.center],
    ['d', undefined, undefined],
  ])
  expect(transitionMarkers([], [grouped])).toEqual([grouped])
  expect(transitionMarkers([grouped], [])).toEqual([])
})

test('uses the shorter extent when starts straddle the antimeridian', () => {
  expect(
    collectionBounds([
      [178, 55],
      [-179, 60],
    ]),
  ).toEqual([178, 55, 181, 60])
})

const filmFixture = {
  url: 'https://youtu.be/0123456789A',
  metadata: {
    forYouTubeId: '0123456789A',
    title: { en: 'First', cs: 'První', sv: 'Första' },
    durationMinutes: 10,
    hikeId: '11111111-2222-3333-4444-555555555555',
  },
  thumbnail: { src: '/first.png', width: 320, height: 180 },
  trailers: { en: 'https://youtu.be/0123456789B' },
}

test('homepage highlights respect the public plan, latest end, film identity and sparse fallbacks', () => {
  const film = resolveFilm(filmFixture, 'en')
  if (!film?.hikeId) {
    throw new Error('Invalid test film')
  }
  const same = hike(film.hikeId, { title: 'Bergslagsleden' })
  const previous = hike('2025', { title: same.title, actual_end_at: '2025-02-01T00:00:00Z' })
  const aborted = hike('latest', { status: 'aborted', actual_end_at: '2026-03-01T00:00:00Z' })
  const plan = hike('next', { status: 'planned' })
  const rows = [previous, same, aborted]
  for (const pick of [false, true]) {
    const destination = pick ? 'pick' : 'locations'
    expect(selectHighlights([...rows, plan], film, pick).pair).toEqual(['film', 'plan'])
    expect(selectHighlights(rows, film, pick).pair).toEqual(['film', 'latest'])
    expect(selectHighlights([previous, { ...same, status: 'planned' }], film, pick).pair).toEqual([
      'film',
      'latest',
    ])
    expect(selectHighlights([same, previous], film, pick).pair).toEqual(['film', destination])
    expect(selectHighlights([previous], film, pick).pair).toEqual(['film', destination])
    expect(selectHighlights(rows, { ...film, hikeId: null }, pick).pair).toEqual([
      'film',
      destination,
    ])
    expect(selectHighlights([...rows, plan], null, pick).pair).toEqual([destination, 'plan'])
    expect(selectHighlights([same], null, pick).pair).toEqual([destination, 'latest'])
    expect(selectHighlights([], null, pick).pair).toEqual(
      pick ? ['pick', 'hikes'] : ['hikes', 'locations'],
    )
  }
  expect(publicRows([hike('x', { published: false }), hike(' '), same])).toEqual([same])
})

test.each(['en', 'sv', 'cs'] as const)(
  'rejects stale film metadata and handles replacement and removal in %s',
  (locale) => {
    if (featuredFilm) {
      expect(resolveFilm(featuredFilm, locale)).not.toBeNull()
    }
    const record = filmFixture
    const changed = { ...record, url: 'https://youtu.be/abcdefghijk', trailers: {} }
    expect(resolveFilm(changed, locale)).toBeNull()
    expect(resolveFilm(null, locale)).toBeNull()
    const replacement = {
      ...changed,
      thumbnail: { ...record.thumbnail, src: '/new.png' },
      metadata: {
        title: { en: 'New', cs: 'Nový', sv: 'Ny' },
        durationMinutes: 20,
        forYouTubeId: 'abcdefghijk',
        hikeId: null,
      },
    }
    expect(resolveFilm(replacement, locale)).toMatchObject({
      videoId: 'abcdefghijk',
      title: replacement.metadata.title[locale],
      durationMinutes: 20,
      thumbnail: { src: '/new.png' },
      trailer: undefined,
      hikeId: null,
    })
    for (const invalid of [
      { durationMinutes: 0 },
      { title: { ...record.metadata.title, sv: '' } },
      { hikeId: 'bad' },
    ]) {
      expect(
        resolveFilm({ ...record, metadata: { ...record.metadata, ...invalid } }, locale),
      ).toBeNull()
    }
  },
)
