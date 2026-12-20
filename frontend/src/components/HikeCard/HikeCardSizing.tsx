'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'

import styles from './HikeCard.module.scss'

export function HikeCardSizing({
  children,
  id,
  className = styles.cardSizing,
}: {
  children: ReactNode
  id?: string
  className?: string
}) {
  const scope = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = scope.current
    if (!element || typeof ResizeObserver === 'undefined') {
      return
    }

    const titles = [...element.querySelectorAll(`.${styles.card} .${styles.title}`)]
    const footers = [...element.querySelectorAll(`.${styles.card} .${styles.footerContent}`)]
    const update = () => {
      const titleHeight = Math.max(
        0,
        ...titles.map((title) => title.getBoundingClientRect().height),
      )
      const footerHeight = Math.max(
        0,
        ...footers.map((footer) => footer.getBoundingClientRect().height),
      )
      element.style.setProperty('--hike-card-title-height', String(titleHeight) + 'px')
      element.style.setProperty('--hike-card-footer-height', String(footerHeight) + 'px')
    }

    update()
    const observer = new ResizeObserver(update)
    // Observe the natural content, whose height stays independent of the reserved space.
    for (const content of [...titles, ...footers]) {
      observer.observe(content)
    }

    return () => {
      observer.disconnect()
    }
  }, [children])

  return (
    <div ref={scope} id={id} className={className}>
      {children}
    </div>
  )
}
