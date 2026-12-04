import { useEffect } from 'react'
import { useEditorRead } from './useEditorRead'
import { translationChanged } from '@/admin/managedTranslations'

export function useTranslationPoll<T>(load?: (signal: AbortSignal) => Promise<T>, owner?: string) {
  const result = useEditorRead(load, owner ? 5000 : 3500)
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
