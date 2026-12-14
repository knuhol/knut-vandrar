import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Map as MapInstance } from 'maplibre-gl'

import { projectStart } from './camera'
import styles from './HikeOverviewMap.module.scss'
import type { MarkerMotion } from './markerTransitions'

import { motionDuration } from '@/navigation/motion'

type MotionFrame = { transform: string; opacity: string }
const settled: MotionFrame = { transform: 'none', opacity: '1' }

export function MarkerPosition({
  map,
  id,
  motion,
  finish,
  children,
}: {
  map?: MapInstance
  id: string
  motion?: MarkerMotion
  finish: (id: string, motion: MarkerMotion) => void
  children: ReactNode
}) {
  const marker = useRef<HTMLDivElement>(null)
  const interrupted = useRef<MotionFrame | null>(null)

  useLayoutEffect(() => {
    const element = marker.current
    if (!motion || !map || !element) {
      interrupted.current = null
      return
    }
    const duration = motionDuration(element, '--duration-map-overlay')
    if (duration === 0) {
      finish(id, motion)
      return
    }

    const home = projectStart(map, motion.center)
    const anchor = projectStart(map, motion.anchor)
    const faded = {
      transform: `translate(${String(anchor.x - home.x)}px, ${String(anchor.y - home.y)}px) scale(0.86)`,
      opacity: '0',
    }
    const leaving = motion.phase === 'leaving'
    const start = interrupted.current ?? (leaving ? settled : faded)
    interrupted.current = null
    const animation = element.animate([start, leaving ? faded : settled], {
      duration,
      easing: getComputedStyle(element).getPropertyValue('--ease-entrance').trim() || 'ease-out',
      fill: 'both',
    })
    animation.onfinish = () => {
      finish(id, motion)
    }

    return () => {
      if (animation.playState !== 'finished') {
        // A quick reversal continues from the currently visible position and opacity.
        const { transform, opacity } = getComputedStyle(element)
        interrupted.current = { transform, opacity }
      }
      animation.cancel()
    }
  }, [finish, id, map, motion])

  return (
    <div
      className={styles.markerPosition}
      ref={marker}
      inert={motion?.phase === 'leaving'}
      data-marker-motion={motion?.phase}
    >
      {children}
    </div>
  )
}
