import { useCallback, useState } from 'react'

import { useEditorRead } from '../useEditorRead'
import { tagApi, type TagPage } from '@/admin/tags'

export function useTagPages<T>(path: string, search: string, active: boolean, limit: number) {
  const key = path + '?' + search
  const [previous, setPrevious] = useState<{ key: string; items: T[]; total: number }>()
  const current = previous?.key === key ? previous : undefined
  const items = current?.items ?? []
  const offset = items.length
  const read = useCallback(
    (signal: AbortSignal) =>
      tagApi<TagPage<T>>(
        `${key}&limit=${String(limit)}&offset=${String(offset)}`,
        'GET',
        undefined,
        signal,
      ),
    [key, limit, offset],
  )
  const page = useEditorRead(active ? read : undefined)
  const results = [...items, ...(page.data?.items ?? [])]
  const total = page.data?.total ?? current?.total

  return {
    items: active ? results : [],
    total,
    pending: active && page.refreshing,
    error: page.error,
    retry: page.refresh,
    more:
      !page.refreshing && !page.error && total !== undefined && results.length < total
        ? () => {
            setPrevious({ key, items: results, total })
          }
        : undefined,
    reset: () => {
      setPrevious(undefined)
    },
  }
}
