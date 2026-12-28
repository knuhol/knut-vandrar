import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type {
  GeoJSONSource,
  Map as MapInstance,
  SymbolLayerSpecification,
  StyleSpecification,
  FilterSpecification,
  VectorTileSource,
} from 'maplibre-gl'

import type { Geometry } from '@/locations/geometry'
import type { PlannedMap } from '@/api/tracking'

const DETAIL_ZOOM = 11
const TILE_BUDGET = 24
const REQUEST_BATCH_SIZE = 4
const PEAK_BUDGET = 6
const picnicTypes = ['picnic_site', 'picnic_table']
const accommodationTypes = [
  'alpine_hut',
  'basic_hut',
  'cabin',
  'chalet',
  'wilderness_hut',
  'lodging',
  'hotel',
  'motel',
  'hostel',
  'guest_house',
  'bed_and_breakfast',
  'apartment',
  'holiday_apartment',
  'resort',
  'dormitory',
  'caravan_site',
]
const outdoorNames = [
  ...accommodationTypes,
  'shelter',
  'waterfall',
  'camp_site',
  'trailhead',
  'visitor_centre',
  'visitor_center',
  'campsite',
  ...picnicTypes,
  'drinking_water',
  'spring',
  'water_point',
  'grocery',
]
const busStopTypes = ['bus', 'bus_stop', 'bus_station']
const standardZoomOnly = [
  ...busStopTypes,
  'toilet',
  'viewpoint',
  'observation_tower',
  'lookout_tower',
  'birdwatching_tower',
  'bird_hide',
  'toilets',
]
const labelLayers = ['park', 'water_name', 'waterway', 'mountain_peak'] as const
type LabelLayer = (typeof labelLayers)[number] | 'poi'
const FACILITY_TILE_ZOOM = 14
const FACILITY_OVERVIEW_ZOOM = 11
const FACILITY_DISTANCE_METRES = 500
const IMMEDIATE_TRAIL_DISTANCE_METRES = 100
const BUS_SHELTER_DISTANCE_METRES = 20
const METRES_PER_DEGREE = 111_195
const ROUTE_INDEX_CELL_DEGREES = 0.02

const DETAIL_LABEL_SOURCE = 'hike-context'

function tileMetadata(map: MapInstance) {
  // A URL-based vector source exists before it has resolved its TileJSON.
  const source: { tiles?: string[]; maxzoom: number } | undefined =
    map.getSource<VectorTileSource>('openmaptiles')
  const template = source?.tiles?.[0]
  if (template) {
    return { template, maxZoom: source.maxzoom }
  }
}

type Tile = { x: number; y: number; z: number }
type Bounds = number[][]

function tileRange([[west, south], [east, north]]: Bounds, z: number, pad: boolean) {
  const world = 2 ** z
  const x = (lon: number) => ((lon + 180) / 360) * world
  const y = (lat: number) => {
    const radians = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
    return ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * world
  }
  const xPadding = pad ? Math.max(0.2, (x(east) - x(west)) * 0.15) : 0
  const yPadding = pad ? Math.max(0.2, (y(south) - y(north)) * 0.15) : 0

  return {
    left: Math.floor(x(west) - xPadding),
    right: Math.floor(x(east) + xPadding),
    top: Math.max(0, Math.floor(y(north) - yPadding)),
    bottom: Math.min(world - 1, Math.floor(y(south) + yPadding)),
  }
}

function tilesInRange(
  { left, right, top, bottom }: ReturnType<typeof tileRange>,
  z: number,
  budget = TILE_BUDGET,
) {
  const world = 2 ** z
  const tiles: Tile[] = []
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      tiles.push({ x, y, z })
    }
  }
  const centerX = (left + right) / 2
  const centerY = (top + bottom) / 2

  return tiles
    .sort(
      (a, b) => Math.hypot(a.x - centerX, a.y - centerY) - Math.hypot(b.x - centerX, b.y - centerY),
    )
    .slice(0, budget)
    .map(({ x, y, z }) => ({ x: ((x % world) + world) % world, y, z }))
}

function contextTiles(bounds: Bounds, maxZoom: number) {
  for (let z = Math.min(maxZoom, DETAIL_ZOOM); z >= 8; z--) {
    const range = tileRange(bounds, z, true)
    if ((range.right - range.left + 1) * (range.bottom - range.top + 1) <= TILE_BUDGET) {
      return tilesInRange(range, z)
    }
  }
  return []
}

function routeLongitude(bounds: Bounds) {
  const center = (bounds[0][0] + bounds[1][0]) / 2
  return (lon: number) => center + ((((lon - center + 180) % 360) + 360) % 360) - 180
}

function indexRouteTiles(route: Pick<PlannedMap, 'bounds' | 'lines'>, z: number) {
  const normalizeLongitude = routeLongitude(route.bounds)
  const world = 2 ** z
  const tiles = new Map<string, Tile>()
  const latitudePadding = FACILITY_DISTANCE_METRES / METRES_PER_DEGREE

  function addSegment(a: number[], b: number[]) {
    const west = Math.min(a[0], b[0])
    const east = Math.max(a[0], b[0])
    const south = Math.min(a[1], b[1])
    const north = Math.max(a[1], b[1])
    const span = tileRange(
      [
        [west, south],
        [east, north],
      ],
      z,
      false,
    )
    if (span.right - span.left > 1 || span.bottom - span.top > 1) {
      const midpoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      addSegment(a, midpoint)
      addSegment(midpoint, b)

      return
    }
    const latitude = Math.min(85, Math.max(Math.abs(south), Math.abs(north)) + latitudePadding)
    const longitudePadding = latitudePadding / Math.cos((latitude * Math.PI) / 180)
    const { left, right, top, bottom } = tileRange(
      [
        [west - longitudePadding, south - latitudePadding],
        [east + longitudePadding, north + latitudePadding],
      ],
      z,
      false,
    )
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const wrapped = ((x % world) + world) % world
        tiles.set([wrapped, y].join(','), { x: wrapped, y, z })
      }
    }
  }

  for (const line of route.lines) {
    for (let index = 1; index < line.length; index++) {
      const a = line[index - 1]
      const b = line[index]
      addSegment([normalizeLongitude(a[0]), a[1]], [normalizeLongitude(b[0]), b[1]])
    }
  }

  return tiles
}

function facilityRouteTiles(route: PlannedMap, z: number, viewport: Bounds) {
  const tiles = indexRouteTiles(route, z)
  const world = 2 ** z
  const view = tileRange(viewport, z, false)
  const centerX = (view.left + view.right) / 2
  const centerY = (view.top + view.bottom) / 2
  function distanceFromView(tile: Tile) {
    const dx = (((tile.x - centerX) % world) + world) % world
    return Math.hypot(Math.min(dx, world - dx), tile.y - centerY)
  }

  return [...tiles.values()].sort((a, b) => distanceFromView(a) - distanceFromView(b))
}

async function readLabels(
  template: string,
  tile: Tile,
  signal: AbortSignal,
  kinds: readonly LabelLayer[],
) {
  const { x, y, z } = tile
  const url = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
  const response = await fetch(url, { signal })
  if (!response.ok) {
    // A failed tile can be retried on the next viewport change. An empty tile is reusable.
    throw new Error(`Map label tile request failed (${String(response.status)})`)
  }
  const layers: Partial<Record<LabelLayer, VectorTileLayer>> = new VectorTile(
    new PbfReader(await response.arrayBuffer()),
  ).layers
  const labels: GeoJSON.Feature<GeoJSON.Point>[] = []
  const busStops: number[][] = []
  for (const kind of kinds) {
    const layer = layers[kind]
    for (let index = 0; layer && index < layer.length; index++) {
      const feature = layer.feature(index)
      const properties: Partial<typeof feature.properties> = feature.properties
      const { name, 'name:latin': latin, class: category, subclass, ele, rank } = properties
      if (
        kind === 'poi' &&
        [category, subclass].some((type) => typeof type === 'string' && busStopTypes.includes(type))
      ) {
        const { geometry } = feature.toGeoJSON(x, y, z)
        if (geometry.type === 'Point') {
          busStops.push(geometry.coordinates)
        } else if (geometry.type === 'MultiPoint') {
          busStops.push(...geometry.coordinates)
        }
        continue
      }
      const types = [category, subclass].filter((type): type is string => typeof type === 'string')
      const label = name ?? latin ?? ''
      if (
        typeof label !== 'string' ||
        (!label && kind !== 'poi') ||
        (kind === 'waterway' && category !== 'river') ||
        (kind === 'poi' &&
          (![category, subclass].some(
            (type) => typeof type === 'string' && outdoorNames.includes(type),
          ) ||
            [category, subclass].some(
              (type) => typeof type === 'string' && standardZoomOnly.includes(type),
            )))
      ) {
        continue
      }
      const { geometry } = feature.toGeoJSON(x, y, z)

      let coordinates
      if (geometry.type === 'Point') {
        coordinates = geometry.coordinates
      } else if (geometry.type === 'LineString') {
        coordinates = geometry.coordinates[Math.floor(geometry.coordinates.length / 2)]
      }

      if (!coordinates) {
        continue
      }
      labels.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates },
        properties: {
          kind,
          class: category ?? '',
          subclass: subclass ?? '',
          name: label,
          ele: Number(ele) || 0,
          rank: Number(rank) || 99,
          genericShelter:
            types.includes('shelter') && !types.some((type) => accommodationTypes.includes(type)),
        },
      })
    }
  }

  return labels.filter(({ properties, geometry }) => {
    if (
      properties?.kind !== 'poi' ||
      properties.name ||
      (properties.class !== 'shelter' && properties.subclass !== 'shelter')
    ) {
      return true
    }
    const [lon, lat] = geometry.coordinates
    const longitudeScale = Math.cos((lat * Math.PI) / 180)

    return !busStops.some(([stopLon, stopLat]) => {
      const deltaLon = ((((stopLon - lon + 180) % 360) + 360) % 360) - 180
      return (
        Math.hypot(deltaLon * longitudeScale, stopLat - lat) * METRES_PER_DEGREE <=
        BUS_SHELTER_DISTANCE_METRES
      )
    })
  })
}

async function readTileBatches(
  template: string,
  tiles: Tile[],
  signal: AbortSignal,
  kinds: readonly LabelLayer[],
  onBatch: (results: { tile: Tile; features: Facility[] }[]) => void,
) {
  for (let index = 0; index < tiles.length && !signal.aborted; index += REQUEST_BATCH_SIZE) {
    const batch = await Promise.allSettled(
      tiles.slice(index, index + REQUEST_BATCH_SIZE).map(async (tile) => ({
        tile,
        features: await readLabels(template, tile, signal, kinds),
      })),
    )
    onBatch(batch.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])))
  }
}

function labelKey({ geometry: { coordinates }, properties }: Facility) {
  const { kind, name, class: category, subclass } = properties ?? {}
  // Tile buffers repeat features. Keep separate facilities at the same trail stop.
  return kind === 'poi'
    ? JSON.stringify([kind, category, subclass, name, ...coordinates])
    : JSON.stringify([
        kind,
        name,
        ...(kind === 'waterway' ? [] : coordinates.map((value) => value.toFixed(3))),
      ])
}

async function readTiles(
  template: string,
  tiles: Tile[],
  signal: AbortSignal,
  kinds: readonly LabelLayer[],
  onBatch?: (features: Facility[]) => void,
) {
  const labels = new Map<string, Facility>()
  await readTileBatches(template, tiles, signal, kinds, (batch) => {
    const fresh: Facility[] = []
    for (const { features } of batch) {
      for (const feature of features) {
        const key = labelKey(feature)
        if (!labels.has(key)) {
          labels.set(key, feature)
          fresh.push(feature)
        }
      }
    }
    if (fresh.length > 0) {
      onBatch?.(fresh)
    }
  })

  return [...labels.values()]
}

export async function loadDetailLabels(
  template: string,
  bounds: Bounds,
  maxZoom: number,
  signal: AbortSignal,
): Promise<GeoJSON.FeatureCollection<GeoJSON.Point>> {
  const features = await readTiles(template, contextTiles(bounds, maxZoom), signal, labelLayers)
  const peaks = features
    .filter((feature) => feature.properties?.kind === 'mountain_peak')
    .sort((a, b) => Number(b.properties?.ele) - Number(a.properties?.ele))
    .slice(0, PEAK_BUDGET)
  const context = features.filter((feature) => feature.properties?.kind !== 'mountain_peak')

  return { type: 'FeatureCollection', features: [...context, ...peaks] }
}

function overviewName(name: string) {
  return name
    .toLowerCase()
    .replace(/s?\s+(?:naturvårdsområde|naturreservat|nationalpark|kansallispuisto)$/u, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

export function selectOverviewLabels(
  features: GeoJSON.Feature<GeoJSON.Point>[],
  width: number,
  height: number,
  project: (coordinates: number[]) => { x: number; y: number },
  nearTrail: (coordinates: number[]) => boolean,
  areaName = '',
) {
  const columns = Math.max(1, Math.floor(width / 145))
  const rows = Math.max(1, Math.floor(height / 105))
  const budget = columns * rows
  const areaKey = overviewName(areaName)
  const candidates = features.flatMap((feature) => {
    const { coordinates } = feature.geometry
    const { x, y } = project(coordinates)
    const name = overviewName(String(feature.properties?.name ?? ''))
    if (x < 0 || y < 0 || x > width || y > height || !name || name === areaKey) {
      return []
    }
    const kind = String(feature.properties?.kind ?? '')

    let priority
    if (kind === 'park' || kind === 'water_name') {
      priority = 0
    } else if (kind === 'mountain_peak') {
      priority = 1
    } else {
      priority = 2
    }

    return [{ feature, name, x, y, priority }]
  })
  const crowded = candidates.length > budget
  const ordered = crowded
    ? candidates
        .map((candidate) => ({
          ...candidate,
          score: candidate.priority + (nearTrail(candidate.feature.geometry.coordinates) ? 0 : 3),
        }))
        .sort((a, b) => a.score - b.score)
    : candidates
  const shown: GeoJSON.Feature<GeoJSON.Point>[] = []
  const names = new Set<string>()
  const usedCells = new Set<number>()
  for (const candidate of ordered) {
    const row = Math.min(rows - 1, Math.floor((candidate.y / height) * rows))
    const column = Math.min(columns - 1, Math.floor((candidate.x / width) * columns))
    const cell = row * columns + column
    if (!names.has(candidate.name) && (!crowded || !usedCells.has(cell))) {
      names.add(candidate.name)
      usedCells.add(cell)
      shown.push(candidate.feature)
    }
  }

  return shown
}

export function addDetailLabelLayer(
  map: MapInstance,
  route: PlannedMap,
  signal: AbortSignal,
  areaName?: string,
) {
  // The overview label identifies the hiking area. Its placement is based on the
  // trail's bounds, so it stays in view even when the park's tile anchor is far away.
  const [[west, south], [east, north]] = route.bounds
  const areaFeatures: GeoJSON.Feature<GeoJSON.Point>[] = areaName
    ? [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [(west + east) / 2, (south + north) / 2] },
          properties: { kind: 'hike-area', name: areaName },
        },
      ]
    : []

  map.addSource(DETAIL_LABEL_SOURCE, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: areaFeatures },
  })
  map.addLayer({
    id: DETAIL_LABEL_SOURCE,
    source: DETAIL_LABEL_SOURCE,
    type: 'symbol',
    minzoom: 8,
    maxzoom: 12,
    filter: ['!=', ['get', 'kind'], 'hike-area'],
    layout: {
      'text-field': [
        'match',
        ['get', 'kind'],
        'park',
        ['upcase', ['get', 'name']],
        'mountain_peak',
        [
          'case',
          ['>', ['get', 'ele'], 0],
          ['concat', '△ ', ['get', 'name'], ' · ', ['to-string', ['get', 'ele']]],
          ['concat', '△ ', ['get', 'name']],
        ],
        ['get', 'name'],
      ],
      'text-font': ['Noto Sans Regular'],
      'text-size': ['match', ['get', 'kind'], 'park', 12, 11],
      'text-padding': 6,
      'text-max-width': 14,
      'symbol-sort-key': [
        'match',
        ['get', 'kind'],
        'park',
        0,
        'water_name',
        2,
        ['+', 3, ['get', 'rank']],
      ],
      'text-variable-anchor': ['center', 'top', 'bottom'],
      'text-radial-offset': 0.3,
    },
    paint: {
      'text-color': route.tokens.forest,
      'text-halo-color': route.tokens.cream,
      'text-halo-width': 1.5,
    },
  })
  if (areaName) {
    map.addLayer({
      id: 'hike-area-label',
      source: DETAIL_LABEL_SOURCE,
      type: 'symbol',
      minzoom: 5,
      maxzoom: 14,
      filter: ['==', ['get', 'kind'], 'hike-area'],
      layout: {
        'text-field': ['upcase', ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-letter-spacing': 0.08,
        'text-max-width': 16,
        'text-padding': 12,
        'text-variable-anchor': ['center', 'left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.8,
      },
      paint: {
        'text-color': route.tokens.forest,
        'text-halo-color': route.tokens.cream,
        'text-halo-width': 1.5,
      },
    })
  }

  let loaded: GeoJSON.Feature<GeoJSON.Point>[] | undefined
  const nearTrail = routeProximity(route)
  function updateLabels() {
    const { clientWidth, clientHeight } = map.getCanvas()
    if (!loaded || !clientWidth || !clientHeight) {
      return
    }
    const features = selectOverviewLabels(
      loaded,
      clientWidth,
      clientHeight,
      ([longitude, latitude]) => map.project([longitude, latitude]),
      (coordinates) => nearTrail(coordinates, 4000),
      areaName,
    )
    void map.getSource<GeoJSONSource>(DETAIL_LABEL_SOURCE)?.setData({
      type: 'FeatureCollection',
      features: [...areaFeatures, ...features],
    })
  }
  async function publishLabels() {
    const tiles = tileMetadata(map)
    if (!tiles) {
      return
    }
    const labels = await loadDetailLabels(tiles.template, route.bounds, tiles.maxZoom, signal)
    if (!signal.aborted) {
      loaded = labels.features
      updateLabels()
    }
  }
  map.once('idle', () => {
    void publishLabels()
  })
  map.on('moveend', updateLabels)
  map.on('resize', updateLabels)
  signal.addEventListener(
    'abort',
    () => {
      map.off('moveend', updateLabels)
      map.off('resize', updateLabels)
    },
    { once: true },
  )
}

export const OUTDOOR_POI_LABEL_SIZE = 14

export function prepareOutdoorFacilities(style: StyleSpecification, initiallyVisible = true) {
  // The separate facility layer replaces these categories, with a distance filter.
  const facilityFilter: FilterSpecification = [
    'all',
    // Generic shelters beyond the early layer's tighter radius remain on the basemap.
    [
      'any',
      ['all', ['!=', ['get', 'class'], 'shelter'], ['!=', ['get', 'subclass'], 'shelter']],
      ['in', ['get', 'class'], ['literal', accommodationTypes]],
      ['in', ['get', 'subclass'], ['literal', accommodationTypes]],
    ],
    ['!', ['in', ['get', 'class'], ['literal', standardZoomOnly]]],
    ['!', ['in', ['get', 'subclass'], ['literal', standardZoomOnly]]],
    [
      'any',
      ['in', ['get', 'class'], ['literal', outdoorNames]],
      ['in', ['get', 'subclass'], ['literal', outdoorNames]],
    ],
  ]
  const poiFilters: {
    id: string
    original?: FilterSpecification
    withEarlyFacilities: FilterSpecification
  }[] = []
  for (const layer of style.layers) {
    if (layer.type === 'symbol' && layer['source-layer'] === 'poi') {
      const original = layer.filter
      const exclude: FilterSpecification = ['!', facilityFilter]
      const withEarlyFacilities: FilterSpecification = original
        ? (['all', original, exclude] as FilterSpecification)
        : exclude
      poiFilters.push({ id: layer.id, original, withEarlyFacilities })
      if (initiallyVisible) {
        layer.filter = withEarlyFacilities
      }
    }
  }

  return (map: MapInstance, visible: boolean) => {
    map.setLayoutProperty(OUTDOOR_FACILITY_LAYER, 'visibility', visible ? 'visible' : 'none')
    for (const { id, original, withEarlyFacilities } of poiFilters) {
      map.setFilter(id, visible ? withEarlyFacilities : (original ?? null))
    }
  }
}

export function routeProximity(route: Pick<PlannedMap, 'bounds' | 'lines'>) {
  type Segment = [number[], number[]]
  const normalizeLongitude = routeLongitude(route.bounds)
  const cell = (coordinate: number) => Math.floor(coordinate / ROUTE_INDEX_CELL_DEGREES)
  const cells = new Map<string, Segment[]>()
  const longSegments: Segment[] = []

  for (const line of route.lines) {
    for (let index = 1; index < line.length; index++) {
      const [start, end] = [line[index - 1], line[index]]
      const a = [normalizeLongitude(start[0]), start[1]]
      const b = [normalizeLongitude(end[0]), end[1]]
      const segment: Segment = [a, b]
      const left = cell(Math.min(a[0], b[0]))
      const right = cell(Math.max(a[0], b[0]))
      const top = cell(Math.min(a[1], b[1]))
      const bottom = cell(Math.max(a[1], b[1]))
      if ((right - left + 1) * (bottom - top + 1) > 64) {
        longSegments.push(segment)
        continue
      }
      for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) {
          const key = [x, y].join(',')
          const segments = cells.get(key) ?? []
          segments.push(segment)
          cells.set(key, segments)
        }
      }
    }
  }

  return ([longitude, latitude]: number[], distanceMetres = FACILITY_DISTANCE_METRES) => {
    const lon = normalizeLongitude(longitude)
    const metresPerLongitude = METRES_PER_DEGREE * Math.cos((latitude * Math.PI) / 180)
    const lonRadius = distanceMetres / metresPerLongitude
    const latRadius = distanceMetres / METRES_PER_DEGREE
    function isNear([a, b]: Segment) {
      const ax = (a[0] - lon) * metresPerLongitude
      const ay = (a[1] - latitude) * METRES_PER_DEGREE
      const dx = (b[0] - a[0]) * metresPerLongitude
      const dy = (b[1] - a[1]) * METRES_PER_DEGREE
      const fraction = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))

      return Math.hypot(ax + fraction * dx, ay + fraction * dy) <= distanceMetres
    }

    for (let x = cell(lon - lonRadius); x <= cell(lon + lonRadius); x++) {
      for (let y = cell(latitude - latRadius); y <= cell(latitude + latRadius); y++) {
        if (cells.get([x, y].join(','))?.some((segment) => isNear(segment))) {
          return true
        }
      }
    }

    return longSegments.some((segment) => isNear(segment))
  }
}

const OUTDOOR_FACILITY_LAYER = 'hike-outdoor-facilities'

function addFacilityLayer(map: MapInstance, tokens: Record<string, string>) {
  const source = OUTDOOR_FACILITY_LAYER
  const layout: SymbolLayerSpecification['layout'] = {
    'icon-image': [
      'coalesce',
      [
        'image',
        [
          'case',
          ['==', ['get', 'class'], 'grocery'],
          'grocery',
          ['coalesce', ['get', 'subclass'], ''],
        ],
      ],
      ['image', ['coalesce', ['get', 'class'], '']],
      [
        'image',
        [
          'match',
          ['coalesce', ['get', 'subclass'], ['get', 'class'], ''],
          accommodationTypes,
          'lodging',
          'information',
        ],
      ],
    ],
    'icon-size': 1.15,
    'icon-padding': 3,
    'icon-allow-overlap': true,
    'icon-optional': true,
    'text-optional': true,
    'text-field': ['coalesce', ['get', 'name'], ['get', 'name:latin'], ''],
    'text-font': ['Noto Sans Bold'],
    'text-size': OUTDOOR_POI_LABEL_SIZE,
    'text-padding': 5,
    'text-max-width': 12,
    'text-anchor': 'top',
    'text-offset': [0, 1],
  }
  const paint = {
    'text-color': tokens.forest,
    'text-halo-color': tokens.cream,
    'text-halo-width': 2,
  }
  map.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: source,
    source,
    type: 'symbol',
    minzoom: FACILITY_OVERVIEW_ZOOM,
    layout,
    paint,
  })
}

type Facility = GeoJSON.Feature<GeoJSON.Point>
type MappedGeometry = { bounds: Bounds; geometry: Geometry }

function routeFacilityFilter(route: Pick<PlannedMap, 'bounds' | 'lines'>) {
  const near = routeProximity(route)
  return ({ geometry, properties }: Facility) => {
    const immediate =
      properties?.genericShelter === true ||
      [properties?.class, properties?.subclass].some(
        (type) => typeof type === 'string' && picnicTypes.includes(type),
      )
    return near(
      geometry.coordinates,
      immediate ? IMMEDIATE_TRAIL_DISTANCE_METRES : FACILITY_DISTANCE_METRES,
    )
  }
}

export function locationFacilityFilter(locations: MappedGeometry[]) {
  const filters = locations.map(({ geometry, bounds }) => {
    if (geometry.type === 'MultiLineString') {
      return routeFacilityFilter({ bounds, lines: geometry.coordinates })
    }
    const [[west, south], [east, north]] = bounds

    return (feature: Facility) => {
      const [x, y] = feature.geometry.coordinates
      if (x < west || x > east || y < south || y > north) {
        return false
      }
      // Count crossings of the original closed rings. Crossing a hole cancels the outer ring.
      let inside = false
      for (const ring of geometry.coordinates) {
        for (let index = 1; index < ring.length; index++) {
          const [ax, ay] = ring[index - 1]
          const [bx, by] = ring[index]
          if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) {
            inside = !inside
          }
        }
      }

      return inside
    }
  })
  // Accept each feature only once, even in overlaps.
  return (feature: Facility) => filters.some((matches) => matches(feature))
}

// A location map can span whole regions. Read only the visible tiles while Places is on.
export function showLocationFacilities(
  map: MapInstance,
  tokens: Record<string, string>,
  locations: MappedGeometry[],
  setVisible: ReturnType<typeof prepareOutdoorFacilities>,
  signal: AbortSignal,
) {
  const source = OUTDOOR_FACILITY_LAYER
  if (!map.getLayer(source)) {
    addFacilityLayer(map, tokens)
  }
  const sourceData = map.getSource<GeoJSONSource>(source)
  // A new filter selection may exclude every previously visible place.
  void sourceData?.setData({ type: 'FeatureCollection', features: [] })
  setVisible(map, true)
  const relevant = locationFacilityFilter(locations)
  let request: AbortController | undefined
  let previous: string | undefined
  const trailTiles = new Set<string>()
  const loaded = new Map<string, Facility[]>()
  const tileKey = ({ x, y }: Tile) => [x, y].join(',')
  let shown = new Map<string, Facility>()

  function publish() {
    const next = new Map<string, Facility>()
    for (const features of loaded.values()) {
      for (const feature of features) {
        next.set(labelKey(feature), feature)
      }
    }
    if (next.size === shown.size && [...next.keys()].every((key) => shown.has(key))) {
      return
    }
    shown = next
    void sourceData?.setData({ type: 'FeatureCollection', features: [...next.values()] })
  }

  function refresh() {
    const basemap = tileMetadata(map)
    if (!basemap || map.getZoom() < FACILITY_OVERVIEW_ZOOM) {
      request?.abort()
      previous = undefined

      return
    }
    const z = Math.min(FACILITY_TILE_ZOOM, basemap.maxZoom)
    const range = tileRange(map.getBounds().toArray(), z, false)
    // A long trail's bounding box can include hundreds of unrelated tiles.
    // Index the same corridor as the hike map, only once the layer can be seen.
    if (trailTiles.size === 0) {
      for (const { bounds, geometry } of locations) {
        if (geometry.type === 'MultiLineString') {
          const tiles = indexRouteTiles({ bounds, lines: geometry.coordinates }, z)
          for (const key of tiles.keys()) {
            trailTiles.add(key)
          }
        }
      }
    }
    const areas = locations.flatMap(({ bounds, geometry }) =>
      geometry.type === 'Polygon' ? [tileRange(bounds, z, true)] : [],
    )
    const tiles = tilesInRange(range, z, Infinity).filter(
      ({ x, y }) =>
        trailTiles.has([x, y].join(',')) ||
        areas.some(
          ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom,
        ),
    )
    const visible = new Set(tiles.map((tile) => tileKey(tile)))
    const key = [...visible].sort().join(';')
    if (key === previous) {
      return
    }
    previous = key
    request?.abort()
    // Retain overlapping tiles so a partial response never erases labels still in view.
    for (const key of loaded.keys()) {
      if (!visible.has(key)) {
        loaded.delete(key)
      }
    }
    publish()
    const missing = tiles.filter((tile) => !loaded.has(tileKey(tile)))
    if (missing.length === 0) {
      return
    }
    const controller = new AbortController()
    request = controller
    void readTileBatches(basemap.template, missing, controller.signal, ['poi'], (batch) => {
      if (controller.signal.aborted || signal.aborted) {
        return
      }
      let added = false
      for (const { tile, features } of batch) {
        const nearby = features.filter((feature) => relevant(feature))
        loaded.set(tileKey(tile), nearby)
        added ||= nearby.length > 0
      }
      if (added) {
        publish()
      }
    })
  }
  refresh()
  const move = map.on('moveend', refresh)

  return () => {
    request?.abort()
    move.unsubscribe()
    if (!signal.aborted) {
      setVisible(map, false)
    }
  }
}

export function addOutdoorFacilities(map: MapInstance, route: PlannedMap) {
  const source = OUTDOOR_FACILITY_LAYER
  const nearRoute = routeFacilityFilter(route)
  addFacilityLayer(map, route.tokens)
  const request = new AbortController()
  let started = false
  function preload() {
    const basemap = tileMetadata(map)
    if (started || !basemap) {
      return
    }
    started = true
    map.off('sourcedata', preload)
    const z = Math.min(FACILITY_TILE_ZOOM, basemap.maxZoom)
    const tiles = facilityRouteTiles(route, z, map.getBounds().toArray())
    const facilities: GeoJSON.Feature<GeoJSON.Point>[] = []
    void readTiles(basemap.template, tiles, request.signal, ['poi'], (features) => {
      const nearby = features.filter((feature) => nearRoute(feature))
      if (!request.signal.aborted && nearby.length > 0) {
        facilities.push(...nearby)
        void map.getSource<GeoJSONSource>(source)?.setData({
          type: 'FeatureCollection',
          features: [...facilities],
        })
      }
    })
  }
  map.on('sourcedata', preload)
  preload()

  return () => {
    map.off('sourcedata', preload)
    request.abort()
  }
}
