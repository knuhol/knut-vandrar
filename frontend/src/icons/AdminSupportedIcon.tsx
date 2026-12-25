import { useEffect, useState } from 'react'
import { IconTag } from '@tabler/icons-react'

import { outlineAssets } from './outlineAssets.generated'

type Geometry = Readonly<Partial<Record<string, readonly string[]>>>
type Asset = (typeof outlineAssets)[number]

const requests = new Map<Asset, Promise<Geometry>>()

async function readGeometry(asset: Asset, cache: RequestCache): Promise<Geometry> {
  const response = await fetch('/assets/tag-icons/' + asset.file, {
    cache,
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    throw new Error('Icon geometry unavailable')
  }

  return (await response.json()) as Geometry
}

function loadGeometry(asset: Asset) {
  const started = requests.get(asset)
  if (started) {
    return started
  }

  const request = readGeometry(asset, 'default')
    .catch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250))

      return readGeometry(asset, 'reload')
    })
    .catch((error: unknown) => {
      requests.delete(asset)
      throw error
    })
  requests.set(asset, request)

  return request
}

export function AdminSupportedIcon({ icon, size }: { icon: string; size: number }) {
  const asset =
    icon === 'tag'
      ? undefined
      : outlineAssets.find(({ last }) => icon.localeCompare(last, 'en') <= 0)
  const [loaded, setLoaded] = useState<{ asset: Asset; geometry: Geometry }>()

  useEffect(() => {
    if (!asset || typeof fetch !== 'function') {
      return
    }

    let active = true
    const selectedAsset = asset
    async function refresh() {
      try {
        const geometry = await loadGeometry(selectedAsset)
        if (active) {
          setLoaded({ asset: selectedAsset, geometry })
        }
      } catch {
        // Keep the tag fallback visible if the asset remains unavailable.
      }
    }
    void refresh()

    return () => {
      active = false
    }
  }, [asset])

  const geometry = loaded && loaded.asset === asset ? loaded.geometry : undefined
  const paths = geometry && Object.hasOwn(geometry, icon) ? geometry[icon] : undefined
  if (!paths) {
    return <IconTag aria-hidden="true" size={size} />
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths.map((d, index) => (
        <path key={index} d={d} />
      ))}
    </svg>
  )
}
