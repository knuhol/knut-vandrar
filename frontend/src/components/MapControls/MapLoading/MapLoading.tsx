'use client'

import { useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'

import styles from './MapLoading.module.scss'
import { Logo } from '@/components/Logo/Logo'

export function MapLoading({
  ready,
  icon = false,
  beneathHeader = false,
  onRevealed,
}: {
  ready: boolean
  icon?: boolean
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
    >
      <span className="visually-hidden">{t('loading')}</span>
      <Logo size={icon ? 'icon' : 'compact'} variant="monochromatic" aria-hidden="true" />
    </div>
  )
}
