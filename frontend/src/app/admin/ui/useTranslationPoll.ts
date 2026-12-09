import { useCallback, useEffect } from 'react'
import { useEditorRead } from './useEditorRead'
import { api } from '@/admin/client'
import { translationChanged } from '@/admin/managedTranslations'

export function useTranslationPoll<T>(
  load?: (signal: AbortSignal) => Promise<T>,
  owner?: string,
  poll = true,
) {
  const result = useEditorRead(load, poll ? (owner ? 5000 : 3500) : undefined)
  const { invalidate } = result
  useEffect(() => {
    if (!load) {
      return
    }
    function changed(event: Event) {
      const updated = (event as CustomEvent<{ owner: string } | undefined>).detail?.owner
      if (!owner || updated === owner) {
        invalidate()
      }
    }
    window.addEventListener(translationChanged, changed)
    return () => {
      window.removeEventListener(translationChanged, changed)
    }
  }, [load, owner, invalidate])
  return result
}

export function useCollectionTranslationReadiness(
  hikeId: string,
  collection: 'photos' | 'achievements',
  expanded: boolean,
) {
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `hikes/${hikeId}/${collection}/optional-translations-missing`,
        'GET',
        undefined,
        signal,
      )) === true,
    [hikeId, collection],
  )
  // A translation change carries the child record ID, while this read covers the entire hike.
  return useTranslationPoll(load, undefined, expanded)
}
