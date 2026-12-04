import { useEffect, useRef } from 'react'
import { useEditorRead } from './useEditorRead'
import { translationChanged } from '@/admin/managedTranslations'

export function useTranslationPoll<T>(load?: (signal: AbortSignal) => Promise<T>) {
  const result = useEditorRead(load)
  const refresh = useRef(result.refresh)
  useEffect(() => {
    refresh.current = result.refresh
  }, [result.refresh])
  useEffect(() => {
    if (!load) {
      return
    }
    const update = () => {
      refresh.current()
    }
    const timer = window.setInterval(update, 3500)
    window.addEventListener(translationChanged, update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(translationChanged, update)
    }
  }, [load])
  return result
}
