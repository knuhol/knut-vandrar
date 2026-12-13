import { useEffect, useMemo, useState } from 'react'

import {
  normalizeTranslations,
  type NormalizedText,
  type TargetLocale,
} from '@/admin/managedTranslations'

export function useTranslationNormalization(
  field: string,
  value: string,
  saved: string | null,
  owner?: string,
  locale?: TargetLocale,
) {
  const request = useMemo(
    () =>
      value === (saved ?? '')
        ? undefined
        : { field_type: field, value, saved, owner_id: owner, locale },
    [field, value, saved, owner, locale],
  )
  const [result, setResult] = useState<{ request: typeof request; text?: NormalizedText }>()
  useEffect(() => {
    if (!request) {
      return
    }
    const active = request
    const controller = new AbortController()
    async function read() {
      try {
        const [text] = await normalizeTranslations([active], controller.signal)
        if (!controller.signal.aborted) {
          setResult({ request: active, text })
        }
      } catch {
        if (!controller.signal.aborted) {
          setResult({ request: active })
        }
      }
    }
    const timer = window.setTimeout(() => void read(), 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [request])

  return result?.request === request ? result?.text : undefined
}
