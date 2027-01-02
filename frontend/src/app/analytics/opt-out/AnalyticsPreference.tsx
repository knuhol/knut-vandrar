'use client'

import { startTransition, useEffect, useState } from 'react'

import { saveAnalyticsPreference } from '@/analytics/preference'
import { Button } from '@/components/Button/Button'
import type { messages } from '@/i18n/messages'

type Copy = (typeof messages)['en']['Site']['analyticsOptOut']
type Status = 'pending' | 'disabled' | 'enabled' | 'disableFailed' | 'enableFailed'

export function AnalyticsPreference({ messages }: { messages: Copy }) {
  const [status, setStatus] = useState<Status>('pending')

  useEffect(() => {
    const saved = saveAnalyticsPreference(true)
    startTransition(() => {
      setStatus(saved ? 'disabled' : 'disableFailed')
    })
  }, [])

  const canEnable = status === 'disabled' || status === 'enableFailed'

  return (
    <>
      <p role="status">{messages[status]}</p>
      <noscript>
        <p>{messages.requiresJavaScript}</p>
      </noscript>
      {canEnable && (
        <div>
          <Button
            onClick={() => {
              setStatus(saveAnalyticsPreference(false) ? 'enabled' : 'enableFailed')
            }}
          >
            {messages.enable}
          </Button>
        </div>
      )}
    </>
  )
}
