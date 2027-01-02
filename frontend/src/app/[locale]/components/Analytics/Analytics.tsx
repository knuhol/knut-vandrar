'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import Script from 'next/script'

import { isAnalyticsDisabled, subscribeToAnalyticsPreference } from '@/analytics/preference'
import {
  initializeAnalytics,
  stopAnalytics,
  trackHomeAction,
  trackPageView,
} from '@/analytics/umami'

type AnalyticsConfig = { websiteId: string; scriptUrl: string }

function canTrack() {
  return !isAnalyticsDisabled()
}

function canTrackOnServer() {
  return false
}

export function Analytics({ config }: { config: AnalyticsConfig | null }) {
  return config && <AnalyticsPreferenceGate config={config} />
}

function AnalyticsPreferenceGate({ config }: { config: AnalyticsConfig }) {
  const enabled = useSyncExternalStore(subscribeToAnalyticsPreference, canTrack, canTrackOnServer)

  return enabled && <AnalyticsTracker config={config} />
}

function AnalyticsTracker({ config }: { config: AnalyticsConfig }) {
  const pathname = usePathname()

  useEffect(() => {
    initializeAnalytics(config.websiteId)

    return () => {
      stopAnalytics()
    }
  }, [config])

  useEffect(() => {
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
