import { useEffect } from 'react'
import { useEditorRead } from './useEditorRead'
import { translationChanged } from '@/admin/managedTranslations'

export function useTranslationPoll<T>(load?: (signal: AbortSignal) => Promise<T>) {
  const result = useEditorRead(load)
  const { refresh } = result
  useEffect(() => {
    if (!load) {
      return
    }
    const timer = window.setInterval(refresh, 3500)
    window.addEventListener(translationChanged, refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(translationChanged, refresh)
    }
  }, [load, refresh])
  return result
}
