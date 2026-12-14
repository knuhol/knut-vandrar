import { useEffect, useState } from 'react'
import { IconTag } from '@tabler/icons-react'

import { outlineAssets } from './outlineAssets.generated'

type Geometry = Readonly<Partial<Record<string, readonly string[]>>>
type Asset = (typeof outlineAssets)[number]
const cache = new Map<Asset, Geometry>()
const pending = new Map<Asset, Promise<Geometry>>()

function load(loader: Asset) {
  const ready = cache.get(loader)
  if (ready) {
    return Promise.resolve(ready)
  }
  const started = pending.get(loader)
  if (started) {
    return started
  }
  async function read() {
    try {
      const response = await fetch('/assets/tag-icons/' + loader.file)
      if (!response.ok) {
        throw new Error('Icon geometry unavailable')
      }
      const geometry = (await response.json()) as Geometry
      cache.set(loader, geometry)

      return geometry
    } finally {
      pending.delete(loader)
    }
  }
  const request = read()
  pending.set(loader, request)

  return request
}

export function AdminSupportedIcon({ icon, size }: { icon: string; size: number }) {
  const loader =
    icon === 'tag'
      ? undefined
      : outlineAssets.find(({ last }) => icon.localeCompare(last, 'en') <= 0)
  const [result, setResult] = useState<{ loader: Asset; failed: boolean }>()

  useEffect(() => {
    if (!loader || typeof fetch !== 'function') {
      return
    }
    let active = true
    const asset = loader
    async function refresh() {
      let failed = false
      try {
        await load(asset)
      } catch {
        failed = true
      }
      if (active) {
        setResult({ loader: asset, failed })
      }
    }
    void refresh()

    return () => {
      active = false
    }
  }, [loader])

  const geometry = loader && cache.get(loader)
  const paths = geometry && Object.hasOwn(geometry, icon) ? geometry[icon] : undefined
  if (!paths && (!loader || geometry || (result?.loader === loader && result.failed))) {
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
      {paths?.map((d, index) => (
        <path key={index} d={d} />
      ))}
    </svg>
  )
}
