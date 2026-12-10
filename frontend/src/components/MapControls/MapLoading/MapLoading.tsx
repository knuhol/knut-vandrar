'use client'

import { useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'

import styles from './MapLoading.module.css'
import { Logo } from '@/components/Logo'

const surfaces = JSON.parse(process.env.NEXT_PUBLIC_MAP_SURFACES ?? '{}') as {
  land?: string
  water?: string
}

export function MapLoading({
  ready,
  beneathHeader = false,
  onRevealed,
}: {
  ready: boolean
  beneathHeader?: boolean
  onRevealed?: () => void
}) {
  const layer = useRef<HTMLDivElement>(null)
  const t = useTranslations('Site.map')

  useLayoutEffect(() => {
    const transitions = layer.current?.getAnimations() ?? []
    if (!ready || !onRevealed) {
      return
    }

    let active = true
    async function finishReveal() {
      await Promise.allSettled(transitions.map((animation) => animation.finished))
      if (active) {
        onRevealed?.()
      }
    }

    void finishReveal()
    return () => {
      active = false
    }
  }, [ready, onRevealed])

  return (
    <div
      ref={layer}
      className={styles.surface}
      data-map-loading=""
      data-ready={ready || undefined}
      data-beneath-header={beneathHeader || undefined}
      aria-hidden={ready}
      role="status"
      style={{ backgroundColor: surfaces.land, color: surfaces.water }}
    >
      <span className="sr-only">{t('loading')}</span>
      <Logo size="compact" variant="monochromatic" aria-hidden="true" />
    </div>
  )
}
