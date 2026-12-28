'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import {
  IconChevronLeft,
  IconChevronRight,
  IconPlayerPause,
  IconPlayerPlay,
} from '@tabler/icons-react'

import { heroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
import { imageUrl } from '@/api/images'
import { responsiveMedia } from '@/config/breakpoints'

const PHOTO_HOLD_MS = 10_000
const CLOUD_COVER_MS = 1500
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

export function HeroPhotoSlideshow() {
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
  const [paused, setPaused] = useState(false)
  const [active, setActive] = useState(0)
  const [pending, setPending] = useState<number>()
  const [loaded, setLoaded] = useState<number[]>([])
  const [failed, setFailed] = useState<number[]>([])
  const available = heroPhotos.map((_, index) => index).filter((index) => !failed.includes(index))
  const slides = [...new Set([active, ...loaded, pending])].filter(
    (index): index is number => index !== undefined && !failed.includes(index),
  )
  const currentPosition = available.indexOf(active)
  const nextAvailable = available[(currentPosition + 1) % available.length]
  const playing = motionAllowed && !paused
  const activeReady = loaded.includes(active) && !failed.includes(active)
  const pendingReady =
    pending !== undefined && loaded.includes(pending) && !failed.includes(pending)
  const cloudy = motionAllowed && activeReady && pendingReady

  useEffect(() => {
    if (
      !playing ||
      !pageVisible ||
      !activeReady ||
      pending !== undefined ||
      nextAvailable === active
    ) {
      return
    }

    const timer = window.setTimeout(() => {
      setPending(nextAvailable)
    }, PHOTO_HOLD_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [active, activeReady, nextAvailable, pageVisible, pending, playing])

  useEffect(() => {
    if (pending === undefined || !pendingReady) {
      return
    }

    const timer = window.setTimeout(
      () => {
        setActive(pending)
        setPending(undefined)
      },
      cloudy ? CLOUD_COVER_MS : 0,
    )

    return () => {
      window.clearTimeout(timer)
    }
  }, [cloudy, pending, pendingReady])

  function browse(step: number) {
    if (pending !== undefined || available.length < 2) {
      return
    }

    const next = currentPosition < 0 && step < 0 ? -1 : currentPosition + step
    setPaused(true)
    setPending(available[(next + available.length) % available.length])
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
              data-crop={photo.crop}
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
                fetchPriority={index === 0 && active === 0 ? 'high' : undefined}
                onLoad={() => {
                  setLoaded((current) => (current.includes(index) ? current : [...current, index]))
                }}
                onError={() => {
                  setFailed((current) => [...current, index])
                  if (index !== active && index !== pending) {
                    return
                  }

                  if (index === pending && activeReady) {
                    setPending(undefined)
                  } else {
                    setPending(available.find((candidate) => candidate !== index))
                  }
                }}
              />
            </picture>
          )
        })}
        <div
          className={styles.cloudWash}
          data-cloudy={cloudy || undefined}
          style={cloudy ? { transitionDuration: `${String(CLOUD_COVER_MS)}ms` } : undefined}
        />
      </div>
      {available.length > 1 && (
        <div className={styles.photoControls} role="group" aria-label={t('label')}>
          {motionAllowed && (
            <button
              type="button"
              aria-label={t(playing ? 'pause' : 'play')}
              onClick={() => {
                setPaused(playing)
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
            aria-disabled={pending !== undefined || undefined}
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
            aria-disabled={pending !== undefined || undefined}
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
