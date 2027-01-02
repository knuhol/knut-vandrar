'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import Script from 'next/script'

import {
  initializeAnalytics,
  isAnalyticsDisabled,
  stopAnalytics,
  trackHomeAction,
  trackPageView,
} from '@/analytics/umami'

type AnalyticsConfig = { websiteId: string; scriptUrl: string }

function subscribeToPreference(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener('pageshow', notify)

  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener('pageshow', notify)
  }
}

export function Analytics({ config }: { config: AnalyticsConfig | null }) {
  return config && <AnalyticsTracker configured={config} />
}

function AnalyticsTracker({ configured }: { configured: AnalyticsConfig }) {
  const pathname = usePathname()
  const disabled = useSyncExternalStore(subscribeToPreference, isAnalyticsDisabled, () => true)
  const config = disabled ? null : configured

  useEffect(() => {
    if (!config) {
      return
    }
    initializeAnalytics(config.websiteId)

    return () => {
      stopAnalytics()
    }
  }, [config])

  useEffect(() => {
    if (!config) {
      return
    }
    trackPageView()
    function action(event: MouseEvent) {
      if (!(event.target instanceof Element)) {
        return
      }
      const name = event.target.closest<HTMLElement>('[data-home-action]')?.dataset.homeAction
      if (name) {
        trackHomeAction(name, document.documentElement.lang)
      }
    }
    document.addEventListener('click', action, true)

    return () => {
      document.removeEventListener('click', action, true)
    }
  }, [config, pathname])

  if (!config) {
    return null
  }

  return (
    <Script
      id="umami-analytics"
      src={config.scriptUrl}
      data-website-id={config.websiteId}
      data-auto-pageview="false"
      data-performance="true"
      data-before-send="umamiBeforeSend"
      data-exclude-search="true"
      data-exclude-hash="true"
      onReady={trackPageView}
      strategy="afterInteractive"
    />
  )
}
