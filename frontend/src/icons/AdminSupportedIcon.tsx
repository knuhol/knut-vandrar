import { useSyncExternalStore } from 'react'
import { IconTag } from '@tabler/icons-react'

import { outlineAssets } from './outlineAssets.generated'

type Geometry = Readonly<Partial<Record<string, readonly string[]>>>

const INITIAL_RETRY_DELAY = 250
const MAX_RETRY_DELAY = 30_000

async function readGeometry(file: string, cache: RequestCache): Promise<Geometry> {
  const response = await fetch('/assets/tag-icons/' + file, {
    cache,
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    throw new Error('Icon geometry unavailable')
  }

  return (await response.json()) as Geometry
}

function createGeometryStore(file: string) {
  const listeners = new Set<() => void>()
  let geometry: Geometry | undefined
  let loading = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 0

  async function load() {
    if (geometry || loading || retry !== undefined || listeners.size === 0) {
      return
    }

    loading = true
    try {
      geometry = await readGeometry(file, retryDelay ? 'reload' : 'default')
    } catch {
      retryDelay = retryDelay ? Math.min(retryDelay * 2, MAX_RETRY_DELAY) : INITIAL_RETRY_DELAY
      if (listeners.size > 0) {
        retry = setTimeout(() => {
          retry = undefined
          void load()
        }, retryDelay)
      }
    } finally {
      loading = false
    }

    if (geometry) {
      for (const listener of listeners) {
        listener()
      }
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener)
    if (typeof fetch === 'function') {
      void load()
    }

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0 && retry !== undefined) {
        clearTimeout(retry)
        retry = undefined
      }
    }
  }

  return { subscribe, snapshot: () => geometry }
}

const assets = outlineAssets.map(({ last, file }) => ({ last, store: createGeometryStore(file) }))
type GeometryStore = ReturnType<typeof createGeometryStore>

function serverSnapshot() {
  return undefined
}

function OutlineIcon({ icon, size, store }: { icon: string; size: number; store: GeometryStore }) {
  const geometry = useSyncExternalStore(store.subscribe, store.snapshot, serverSnapshot)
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

export function AdminSupportedIcon({ icon, size }: { icon: string; size: number }) {
  const asset =
    icon === 'tag' ? undefined : assets.find(({ last }) => icon.localeCompare(last, 'en') <= 0)
  if (!asset) {
    return <IconTag aria-hidden="true" size={size} />
  }

  return <OutlineIcon icon={icon} size={size} store={asset.store} />
}
