'use client'

import { useEffect, useRef } from 'react'

import styles from './Hero.module.scss'

const MIN_FOREST_PULSE_OPACITY = 0.39
const MAX_FOREST_PULSE_OPACITY = 0.56

export function HeroLandscape() {
  const hero = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = hero.current

    if (!element) {
      return
    }

    const breakpoint = getComputedStyle(element).getPropertyValue('--breakpoint-desktop').trim()
    const enabled = window.matchMedia(
      `(min-width: ${breakpoint}) and (prefers-reduced-motion: no-preference)`,
    )
    let frame: number | undefined
    let previousOffset = -1

    const update = () => {
      frame = undefined
      const offset = enabled.matches ? Math.min(Math.max(window.scrollY, 0) * 0.08, 30) : 0

      if (offset === previousOffset) {
        return
      }
      element.style.setProperty('--poster-offset', `${String(offset)}px`)
      previousOffset = offset
    }

    const schedule = () => {
      frame ??= window.requestAnimationFrame(update)
    }

    const varyForestOpacity = (event?: AnimationEvent) => {
      if (event?.pseudoElement) {
        return
      }

      const range = MAX_FOREST_PULSE_OPACITY - MIN_FOREST_PULSE_OPACITY
      const opacity = MIN_FOREST_PULSE_OPACITY + Math.random() * range
      element.style.setProperty('--forest-pulse-opacity', opacity.toFixed(3))
    }

    schedule()
    varyForestOpacity()
    element.addEventListener('animationiteration', varyForestOpacity)
    window.addEventListener('scroll', schedule, { passive: true })
    enabled.addEventListener('change', schedule)

    return () => {
      element.removeEventListener('animationiteration', varyForestOpacity)
      window.removeEventListener('scroll', schedule)
      enabled.removeEventListener('change', schedule)
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame)
      }
    }
  }, [])

  return <div aria-hidden="true" className={styles.landscape} ref={hero} />
}
