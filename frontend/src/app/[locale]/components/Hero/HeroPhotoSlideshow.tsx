'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'

import { heroPhotos, shuffleHeroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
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

type PhotoRequest = { index: number; order?: readonly number[]; ready?: boolean }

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
  const artwork = useRef<HTMLDivElement>(null)
  const cloudWash = useRef<HTMLDivElement>(null)
  const uncoverUntil = useRef(0)
  const [heroVisible, setHeroVisible] = useState(false)
  const [order, setOrder] = useState(initialPhotoOrder)
  const [active, setActive] = useState(initialPhotoOrder[0])
  const [pending, setPending] = useState<PhotoRequest>()
  const [activeLoaded, setActiveLoaded] = useState(false)
  const [failed, setFailed] = useState<number[]>([])
  const available = useMemo(() => order.filter((index) => !failed.includes(index)), [order, failed])
  const pendingIndex = pending?.index
  const slides = [...new Set([active, pendingIndex])].filter(
    (index): index is number => index !== undefined && !failed.includes(index),
  )
  const currentPosition = available.indexOf(active)
  const activeReady = activeLoaded && !failed.includes(active)
  const pendingReady = pending?.ready && !failed.includes(pending.index)

  useEffect(() => {
    const element = artwork.current
    if (!element) {
      return
    }

    const observer = new IntersectionObserver(([entry]) => {
      setHeroVisible(entry.isIntersecting)
    })
    observer.observe(element)

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    if (
      !motionAllowed ||
      !pageVisible ||
      !heroVisible ||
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
  }, [
    active,
    activeReady,
    available,
    currentPosition,
    heroVisible,
    motionAllowed,
    pageVisible,
    pending,
  ])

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
      setActiveLoaded(true)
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
    <div className={styles.artwork} ref={artwork} aria-hidden="true">
      {slides.map((index) => {
        const photo = heroPhotos[index]
        const [small, medium, large] = photo.sources
        const desktopSources = `${small.src} 960w, ${medium.src} 1600w, ${large.src} 2560w`

        return (
          <picture
            key={medium.src}
            className={styles.slide}
            data-slide={index === active ? 'active' : 'inactive'}
          >
            <source media={responsiveMedia.tablet} srcSet={desktopSources} sizes="100vw" />
            <source srcSet={`${small.src} 1x, ${medium.src} 2x`} />
            <Image
              src={medium.src}
              alt=""
              fill
              unoptimized
              loading="eager"
              fetchPriority={
                index === initialPhotoOrder[0] && index === active ? 'high' : undefined
              }
              style={{ objectPosition: photo.position }}
              onLoad={() => {
                if (index === active) {
                  setActiveLoaded(true)

                  return
                }

                // Only the request that mounted this picture can mark it ready.
                setPending((request) =>
                  request && request === pending && !request.ready
                    ? { ...request, ready: true }
                    : request,
                )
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
                  if (fallback !== pendingIndex) {
                    setPending(fallback === undefined ? undefined : { index: fallback })
                  }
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
