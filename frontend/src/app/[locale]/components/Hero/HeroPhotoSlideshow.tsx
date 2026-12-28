'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import {
  IconChevronLeft,
  IconChevronRight,
  IconPlayerPause,
  IconPlayerPlay,
} from '@tabler/icons-react'

import { heroPhotos, shuffleHeroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
import { imageUrl } from '@/api/images'
import { responsiveMedia } from '@/config/breakpoints'

const AUTO_COVER_MS = 11_000
const MANUAL_COVER_MS = 1500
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

type PhotoRequest = { index: number; automatic: boolean; order?: readonly number[] }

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
  const t = useTranslations('Site.heroPhotos')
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
  const [paused, setPaused] = useState(false)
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
  const playing = motionAllowed && !paused
  const activeReady = loaded.includes(active) && !failed.includes(active)
  const pendingReady =
    pendingIndex !== undefined && loaded.includes(pendingIndex) && !failed.includes(pendingIndex)
  const manualChangePending = pending !== undefined && !pending.automatic

  useEffect(() => {
    if (!playing || !pageVisible || !activeReady || pending !== undefined || available.length < 2) {
      return
    }

    const timer = window.setTimeout(
      () => {
        const next = available.at(currentPosition + 1)
        if (next !== undefined) {
          setPending({ index: next, automatic: true })

          return
        }

        const nextOrder = shuffleHeroPhotos(available, active)
        setPending({ index: nextOrder[0], automatic: true, order: nextOrder })
      },
      Math.max(0, uncoverUntil.current - performance.now()),
    )

    return () => {
      window.clearTimeout(timer)
    }
  }, [active, activeReady, available, currentPosition, pageVisible, pending, playing])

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

    const endOpacity = next ? CLOUD_OPACITY : 0
    const keyframes = next?.automatic
      ? cloudBuildKeyframes(startOpacity)
      : [{ opacity: startOpacity, easing: 'ease-in-out' }, { opacity: endOpacity }]
    let duration = UNCOVER_MS
    if (next) {
      duration = next.automatic ? AUTO_COVER_MS : MANUAL_COVER_MS
    }
    const animation = wash.animate(keyframes, { duration, fill: 'forwards' })
    if (next) {
      animation.onfinish = () => {
        showNext(next, UNCOVER_MS)
      }
    }

    return () => {
      // Continue from the visible wash when a control interrupts an animation.
      wash.style.opacity = getComputedStyle(wash).opacity
      animation.cancel()
    }
  }, [activeReady, motionAllowed, pending, pendingReady])

  function browse(step: number) {
    if (manualChangePending || available.length < 2) {
      return
    }

    const next = currentPosition < 0 && step < 0 ? -1 : currentPosition + step
    setPaused(true)
    setPending({ index: available[(next + available.length) % available.length], automatic: false })
  }

  return (
    <>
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
                    setPending(
                      fallback === undefined ? undefined : { index: fallback, automatic: false },
                    )
                  }
                }}
              />
            </picture>
          )
        })}
        <div className={styles.cloudWash} ref={cloudWash} />
      </div>
      {available.length > 1 && (
        <div className={styles.photoControls} role="group" aria-label={t('label')}>
          {motionAllowed && (
            <button
              type="button"
              aria-label={t(playing ? 'pause' : 'play')}
              onClick={() => {
                setPaused(playing)
                if (playing && pending?.automatic) {
                  setPending(undefined)
                }
              }}
            >
              {playing ? (
                <IconPlayerPause aria-hidden="true" />
              ) : (
                <IconPlayerPlay aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            aria-label={t('previous')}
            aria-disabled={manualChangePending || undefined}
            onClick={() => {
              browse(-1)
            }}
          >
            <IconChevronLeft aria-hidden="true" />
          </button>
          <span aria-live={playing ? 'off' : 'polite'}>
            {t('position', { current: currentPosition + 1, total: available.length })}
          </span>
          <button
            type="button"
            aria-label={t('next')}
            aria-disabled={manualChangePending || undefined}
            onClick={() => {
              browse(1)
            }}
          >
            <IconChevronRight aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  )
}
