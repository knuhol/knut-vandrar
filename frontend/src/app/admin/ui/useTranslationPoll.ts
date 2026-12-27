import { useCallback, useEffect } from 'react'
import { useEditorRead } from './useEditorRead'
import { api } from '@/admin/client'
import { TRANSLATION_CHANGED } from '@/admin/managedTranslations'

export function useTranslationPoll<T>(
  load?: (signal: AbortSignal) => Promise<T>,
  owner?: string,
  poll = true,
) {
  const interval = owner ? 5000 : 3500
  const pollInterval = poll ? interval : undefined

  const result = useEditorRead(load, pollInterval)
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
    window.addEventListener(TRANSLATION_CHANGED, changed)

    return () => {
      window.removeEventListener(TRANSLATION_CHANGED, changed)
    }
  }, [load, owner, invalidate])

  return result
}

export function useCollectionTranslationReadiness(
  hikeId: string | null,
  collection: 'photos' | 'achievements',
  expanded: boolean,
) {
  const load = useCallback(
    async (signal: AbortSignal) =>
      (await api(
        `hikes/${hikeId ?? ''}/${collection}/translations-missing`,
        'GET',
        undefined,
        signal,
      )) === true,
    [hikeId, collection],
  )
  // A translation change carries the child record ID, while this read covers the entire hike.
  return useTranslationPoll(hikeId ? load : undefined, undefined, expanded)
}
