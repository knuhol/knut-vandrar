'use client'
import { useMemo, useState, useRef, useEffect } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { HikeOverviewMap, type MapHike } from '../hikes/components/HikeOverviewMap/HikeOverviewMap'
import styles from './Locations.module.scss'
import { LocationCard } from '@/components/LocationCard/LocationCard'
import { Heading } from '@/components/Heading/Heading'
import { locationCover, type CardData } from '@/locations/presentation'
import { geometryBounds, labelPoint } from '@/locations/geometry'
import type { Destination } from '@/api/locations'

export type CollectionLocation = CardData & Pick<Destination, 'area_m2'>
type MappedLocation = CollectionLocation & Pick<Destination, 'geometry'>
type Geometries = Record<string, NonNullable<Destination['geometry']>>

function LocationMap({
  items,
  excluded,
  detail = false,
  geometryPending = false,
  onMovingChange,
  onPopupChange,
}: {
  items: MappedLocation[]
  excluded?: ReadonlySet<string>
  detail?: boolean
  geometryPending?: boolean
  onMovingChange?: (moving: boolean) => void
  onPopupChange?: (open: boolean) => void
}) {
  const t = useTranslations('Site.locations')
  const markers = useMemo(
    () =>
      items.flatMap((item, index): MapHike[] => {
        const { location, geometry } = item
        if (!geometry?.type || !geometry.coordinates[0]?.length) {
          return []
        }
        const areaColor = item.terrain === 'mountain' ? '#344850' : '#94B1A2'
        const shape = { type: geometry.type, coordinates: geometry.coordinates }

        const bounds = geometryBounds(shape)

        return [
          {
            id: location.id,
            title: location.name,
            label: location.name,
            photo: locationCover(item, 'thumbnail'),
            mountainLocation: item.terrain === 'mountain',
            category: null,
            chooserOrder: index,
            start: labelPoint(shape, bounds),
            preview: detail ? null : <LocationCard item={item} preview />,
            feature: {
              geometry: shape,
              bounds,
              surface: item.terrain === 'mountain' ? '#344850' : '#36504A',
              color: location.kind === 'trail' ? '#F39200' : areaColor,
              area: item.area_m2 ?? 0,
            },
          },
        ]
      }),
    [items, detail],
  )
  const intro = (
    <>
      <Heading as="h1" variant="section" tone="inverse">
        {t('mapTitle')}
      </Heading>
      <p className={styles.introduction}>{t('introduction')}</p>
    </>
  )

  return (
    <HikeOverviewMap
      hikes={markers}
      introduction={intro}
      browseTarget="locations"
      locations
      excluded={excluded}
      detail={detail}
      geometryPending={geometryPending}
      onMovingChange={onMovingChange}
      onPopupChange={onPopupChange}
    />
  )
}

export function LocationCollectionMap({
  items,
  excluded,
  onMovingChange,
  onPopupChange,
}: {
  items: CollectionLocation[]
  excluded: ReadonlySet<string>
  onMovingChange: (moving: boolean) => void
  onPopupChange: (open: boolean) => void
}) {
  const locale = useLocale()
  const [geometries, setGeometries] = useState<Geometries>()
  useEffect(() => {
    if (items.length === 0) {
      return
    }
    const controller = new AbortController()
    async function loadGeometry() {
      try {
        const query = new URLSearchParams({ locale })
        const response = await fetch(`/locationGeometry.json.gz?${query}`, {
          signal: controller.signal,
        })
        if (!response.ok || !response.body) {
          throw new Error('Could not load location geometry')
        }
        const geometry = new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
        const data = (await geometry.json()) as Geometries
        if (!controller.signal.aborted) {
          setGeometries(data)
        }
      } catch {
        if (!controller.signal.aborted) {
          setGeometries({})
        }
      }
    }
    void loadGeometry()

    return () => {
      controller.abort()
    }
  }, [items, locale])

  const mapped = useMemo(
    () => items.map((item) => ({ ...item, geometry: geometries?.[item.location.id] ?? null })),
    [items, geometries],
  )

  return (
    <LocationMap
      items={mapped}
      excluded={excluded}
      geometryPending={items.length > 0 && !geometries}
      onMovingChange={onMovingChange}
      onPopupChange={onPopupChange}
    />
  )
}

export function DestinationMap({ item }: { item: MappedLocation }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '500px' },
    )
    if (ref.current) {
      observer.observe(ref.current)
    }

    return () => {
      observer.disconnect()
    }
  }, [])

  return (
    <div ref={ref} className={styles.detailMap}>
      {visible && <LocationMap items={[item]} detail />}
    </div>
  )
}
