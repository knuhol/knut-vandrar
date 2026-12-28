'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { useLocale } from 'next-intl'

import { heroPhotos, shuffleHeroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
import { imageUrl } from '@/api/images'
import { responsiveMedia } from '@/config/breakpoints'

const COVER_MS = 11_000
const UNCOVER_MS = 1800
const CLOUD_OPACITY = 0.94
const MOTION_QUERY = '(prefers-reduced-motion: no-preference)'

function subscribeToMotion(change: () => void) {
  const preference = window.matchMedia(MOTION_QUERY)
  preference.addEventListener('change', change)

  return () => {
    preference.removeEventListener('change', change)
  }
}

function subscribeToVisibility(change: () => void) {
  document.addEventListener('visibilitychange', change)

  return () => {
    document.removeEventListener('visibilitychange', change)
  }
}

type PhotoRequest = { index: number; order?: readonly number[] }

function cloudBuildKeyframes(start: number): Keyframe[] {
  const opacityBetween = (min: number, max: number) =>
    start + (CLOUD_OPACITY - start) * (min + Math.random() * (max - min))

  return [
    { offset: 0, opacity: start },
    { offset: 0.3, opacity: opacityBetween(0.08, 0.22) },
    { offset: 0.6, opacity: opacityBetween(0.28, 0.54) },
    { offset: 0.82, opacity: opacityBetween(0.6, 0.84) },
    { offset: 1, opacity: CLOUD_OPACITY },
  ].map((frame) => ({ ...frame, easing: 'ease-in-out' }))
}

export function HeroPhotoSlideshow({
  initialPhotoOrder,
}: {
  initialPhotoOrder: readonly number[]
}) {
  const locale = useLocale()
  const motionAllowed = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(MOTION_QUERY).matches,
    () => false,
  )
  const pageVisible = useSyncExternalStore(
    subscribeToVisibility,
    () => !document.hidden,
    () => false,
  )
  const cloudWash = useRef<HTMLDivElement>(null)
  const uncoverUntil = useRef(0)
  const [order, setOrder] = useState(initialPhotoOrder)
  const [active, setActive] = useState(initialPhotoOrder[0])
  const [pending, setPending] = useState<PhotoRequest>()
  const [loaded, setLoaded] = useState<number[]>([])
  const [failed, setFailed] = useState<number[]>([])
  const available = useMemo(() => order.filter((index) => !failed.includes(index)), [order, failed])
  const pendingIndex = pending?.index
  const slides = [...new Set([active, ...loaded, pendingIndex])].filter(
    (index): index is number => index !== undefined && !failed.includes(index),
  )
  const currentPosition = available.indexOf(active)
  const activeReady = loaded.includes(active) && !failed.includes(active)
  const pendingReady =
    pendingIndex !== undefined && loaded.includes(pendingIndex) && !failed.includes(pendingIndex)

  useEffect(() => {
    if (
      !motionAllowed ||
      !pageVisible ||
      !activeReady ||
      pending !== undefined ||
      available.length < 2
    ) {
      return
    }

    const timer = window.setTimeout(
      () => {
        const next = available.at(currentPosition + 1)
        if (next !== undefined) {
          setPending({ index: next })

          return
        }

        const nextOrder = shuffleHeroPhotos(available, active)
        setPending({ index: nextOrder[0], order: nextOrder })
      },
      Math.max(0, uncoverUntil.current - performance.now()),
    )

    return () => {
      window.clearTimeout(timer)
    }
  }, [active, activeReady, available, currentPosition, motionAllowed, pageVisible, pending])

  useEffect(() => {
    const wash = cloudWash.current
    if (!wash) {
      return
    }

    const next = pendingReady ? pending : undefined
    const startOpacity = Number(getComputedStyle(wash).opacity)

    function showNext(photo: PhotoRequest, revealDuration: number) {
      uncoverUntil.current = performance.now() + revealDuration
      if (photo.order) {
        setOrder(photo.order)
      }
      setActive(photo.index)
      setPending(undefined)
    }

    if (!motionAllowed || (next && !activeReady) || (!next && startOpacity === 0)) {
      wash.style.removeProperty('opacity')
      if (!next) {
        return
      }

      const timer = window.setTimeout(() => {
        showNext(next, 0)
      }, 0)

      return () => {
        window.clearTimeout(timer)
      }
    }

    const keyframes = next
      ? cloudBuildKeyframes(startOpacity)
      : [{ opacity: startOpacity, easing: 'ease-in-out' }, { opacity: 0 }]
    const duration = next ? COVER_MS : UNCOVER_MS
    const animation = wash.animate(keyframes, { duration, fill: 'forwards' })
    if (next) {
      animation.onfinish = () => {
        showNext(next, UNCOVER_MS)
      }
    }

    return () => {
      // Preserve the visible wash until the next animation starts.
      wash.style.opacity = getComputedStyle(wash).opacity
      animation.cancel()
    }
  }, [activeReady, motionAllowed, pending, pendingReady])

  return (
    <div className={styles.artwork} aria-hidden="true">
      {slides.map((index) => {
        const photo = heroPhotos[index]
        const url = (variant: string, digest: string) =>
          imageUrl(
            `/api/locations/${photo.location}/photos/${photo.id}/images/${variant}/${digest}?locale=${locale}`,
          )
        const gallery = url('gallery-960', photo.gallery960)
        const large = url('gallery-1600', photo.gallery1600)
        const full = url('fullscreen', photo.fullscreen)

        return (
          <picture
            key={photo.id}
            className={styles.slide}
            data-slide={index === active ? 'active' : 'inactive'}
          >
            <source
              media={responsiveMedia.tablet}
              srcSet={`${gallery} 960w, ${large} 1600w, ${full} 2560w`}
              sizes="100vw"
            />
            <source srcSet={`${gallery} 1x, ${large} 2x`} />
            <Image
              src={large}
              alt=""
              fill
              unoptimized
              loading="eager"
              fetchPriority={
                index === initialPhotoOrder[0] && index === active ? 'high' : undefined
              }
              style={{ objectPosition: photo.position }}
              onLoad={() => {
                setLoaded((current) => (current.includes(index) ? current : [...current, index]))
              }}
              onError={() => {
                setFailed((current) => [...current, index])
                if (index !== active && index !== pendingIndex) {
                  return
                }

                if (index === pendingIndex && activeReady) {
                  setPending(undefined)
                } else {
                  const fallback = available.find((candidate) => candidate !== index)
                  setPending(fallback === undefined ? undefined : { index: fallback })
                }
              }}
            />
          </picture>
        )
      })}
      <div className={styles.cloudWash} ref={cloudWash} />
    </div>
  )
}
