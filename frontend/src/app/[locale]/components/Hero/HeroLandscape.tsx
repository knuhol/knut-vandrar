'use client'

import { useEffect, useRef } from 'react'

import styles from './Hero.module.scss'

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

    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    enabled.addEventListener('change', schedule)

    return () => {
      window.removeEventListener('scroll', schedule)
      enabled.removeEventListener('change', schedule)
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame)
      }
    }
  }, [])

  return <div aria-hidden="true" className={styles.landscape} ref={hero} />
}
