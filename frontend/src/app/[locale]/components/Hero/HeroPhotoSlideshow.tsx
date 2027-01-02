'use client'

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'

import { decodeHomeImage, HOME_MOTION_QUERY, HomeEntrancePhase } from '../HomeEntrance'
import { heroPhotos, shuffleHeroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
import { responsiveMedia } from '@/config/breakpoints'

const FOREST_IMAGE = '/brand/forest.svg#transparent-sky'
const MIST_IMAGES = ['/trail/mist-0.webp', '/trail/mist-1.webp', '/trail/mist-2.webp']

function subscribeToMotion(change: () => void) {
  const preference = window.matchMedia(HOME_MOTION_QUERY)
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

function settleNeedle(artwork: HTMLElement | null, delay: number) {
  return artwork?.parentElement?.querySelector('[data-needle]')?.animate(
    [-26, 12, -5, 2, 0].map((degrees, index) => ({
      transform: 'rotate(' + String(degrees) + 'deg)',
      easing: 'ease-in-out',
      offset: [0, 0.28, 0.52, 0.76, 1][index],
    })),
    { delay, duration: 1480, endDelay: delay ? 420 : 0 },
  )
}

type PhotoRequest = { index: number; order?: readonly number[]; ready?: boolean }

export function HeroPhotoSlideshow({
  initialPhotoOrder,
}: {
  initialPhotoOrder: readonly number[]
}) {
  const motionAllowed = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(HOME_MOTION_QUERY).matches,
    () => false,
  )
  const pageVisible = useSyncExternalStore(
    subscribeToVisibility,
    () => !document.hidden,
    () => false,
  )
  const entrancePhase = useContext(HomeEntrancePhase)
  const entranceReady = entrancePhase === 'ready' || entrancePhase === 'complete'
  const compassReady = entrancePhase === 'complete'
  const artwork = useRef<HTMLDivElement>(null)
  const t = useTranslations('Site.homepage')
  const playing = useRef<Animation[]>([])
  const entrance = useRef<Animation | undefined>(undefined)
  const [backdropReady, setBackdropReady] = useState(false)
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
    if (!motionAllowed) {
      return
    }

    let mounted = true
    void Promise.allSettled(
      [FOREST_IMAGE, ...MIST_IMAGES].map((source) => decodeHomeImage(source)),
    ).finally(() => {
      if (mounted) {
        setBackdropReady(true)
      }
    })

    return () => {
      mounted = false
    }
  }, [motionAllowed])

  useEffect(() => {
    if (
      !entranceReady ||
      !motionAllowed ||
      !pageVisible ||
      !heroVisible ||
      !activeReady ||
      pending !== undefined ||
      available.length < 2
    ) {
      return
    }

    const timer = window.setTimeout(() => {
      const next = available.at(currentPosition + 1)
      if (next !== undefined) {
        setPending({ index: next })

        return
      }

      const nextOrder = shuffleHeroPhotos(available, active)
      setPending({ index: nextOrder[0], order: nextOrder })
    }, 0)

    return () => {
      window.clearTimeout(timer)
    }
  }, [
    active,
    activeReady,
    available,
    currentPosition,
    entranceReady,
    heroVisible,
    motionAllowed,
    pageVisible,
    pending,
  ])

  useEffect(() => {
    if (!compassReady || !motionAllowed) {
      return
    }
    entrance.current = settleNeedle(artwork.current, 0)

    return () => {
      entrance.current?.cancel()
      entrance.current = undefined
    }
  }, [compassReady, motionAllowed])

  useLayoutEffect(() => {
    const next = artwork.current?.querySelector('[data-slide="inactive"]')
    const wash = artwork.current?.querySelector('[data-mist]')
    const caption = artwork.current?.querySelector('[data-label]')
    if (!pending || !pendingReady || !next || !wash) {
      return
    }
    function advance(photo: PhotoRequest) {
      if (photo.order) {
        setOrder(photo.order)
      }
      setActive(photo.index)
      setActiveLoaded(true)
      setPending(undefined)
    }
    if (!activeReady || !caption) {
      const timer = window.setTimeout(() => {
        advance(pending)
      }, 0)
      return () => {
        window.clearTimeout(timer)
      }
    }
    if (!motionAllowed) {
      return
    }
    const timing = { duration: 16_500, fill: 'forwards' } as const
    const fade = next.animate(
      [{ opacity: 0, offset: 0.77, easing: 'ease-in-out' }, { opacity: 1 }],
      timing,
    )
    const mist = wash.animate(
      [
        { opacity: 0, offset: 0.73, easing: 'ease-in-out' },
        { opacity: 0.44, offset: 0.882, easing: 'ease-in-out' },
        { opacity: 0 },
      ],
      timing,
    )
    const hide = caption.animate(
      [{ opacity: 1, offset: 0.75 }, { opacity: 0, offset: 0.823 }, { opacity: 0 }],
      timing,
    )
    const show = caption.nextElementSibling?.animate(
      [{ opacity: 0, offset: 0.944 }, { opacity: 1 }],
      timing,
    )
    const cycle = show ? [fade, mist, hide, show] : [fade, mist, hide]
    const settle = settleNeedle(artwork.current, 14_600)
    if (settle) {
      cycle.push(settle)
    }
    playing.current = cycle
    fade.onfinish = () => {
      advance(pending)
    }

    return () => {
      cycle.forEach((animation) => {
        animation.cancel()
      })
      playing.current = []
    }
  }, [activeReady, pending, pendingReady, motionAllowed])

  useEffect(() => {
    const initial = entrance.current
    const animations =
      initial && initial.playState !== 'finished' ? [initial, ...playing.current] : playing.current
    for (const animation of animations) {
      if (!motionAllowed) {
        animation.pause()
      } else if (pageVisible && heroVisible) {
        animation.play()
      } else {
        animation.pause()
      }
    }
  }, [motionAllowed, pageVisible, heroVisible, compassReady, pendingReady, activeReady])

  return (
    <div
      className={styles.artwork}
      data-playing={entranceReady && motionAllowed && pageVisible && heroVisible}
      data-home-pending={!backdropReady || (!activeReady && available.length > 0) ? '' : undefined}
      ref={artwork}
      aria-hidden="true"
    >
      <div className={styles.sky}>
        {slides.map((index) => {
          const isActive = index === active
          const isBackground = !isActive && activeReady
          const photo = heroPhotos[index]
          const [small, medium, large, wide] = photo.sources
          const desktopSources = `${small.src} 960w, ${medium.src} 1600w, ${large.src} 2560w, ${wide.src} 3840w`

          return (
            <picture
              key={medium.src}
              className={styles.slide}
              data-home-reveal=""
              data-photo={index}
              data-slide={isActive ? 'active' : 'inactive'}
              data-ready={isActive ? activeReady : Boolean(pendingReady)}
            >
              <source media={responsiveMedia.fullHikeCover} type="image/avif" srcSet={wide.src} />
              <source media={responsiveMedia.tablet} srcSet={desktopSources} sizes="100vw" />
              <source srcSet={`${small.src} 1x, ${medium.src} 2x`} />
              <Image
                src={medium.src}
                alt=""
                fill
                unoptimized
                loading={isBackground ? 'lazy' : 'eager'}
                fetchPriority={isBackground ? 'low' : 'high'}
                style={{ '--position': photo.position } as CSSProperties}
                onLoad={(event) => {
                  if (event.currentTarget.naturalWidth === 0) {
                    return
                  }
                  if (isActive) {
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
        <div className={styles.mist} data-home-reveal="" data-home-backdrop-ready={backdropReady}>
          {MIST_IMAGES.map((source) => (
            <span key={source} style={{ backgroundImage: `url(${source})` }} />
          ))}
        </div>
        <div className={styles.cloudWash} data-mist="" />
      </div>
      <div
        className={styles.forest}
        data-home-reveal=""
        data-home-backdrop-ready={backdropReady}
        style={{ '--hero-forest-image': `url(${FOREST_IMAGE})` } as CSSProperties}
      />
      <div className={styles.scrim} />
      <div className={styles.place} data-home-reveal="">
        {activeReady && <span data-label="">{t(`photoLabels.${String(active)}`)}</span>}
        {pendingReady && <span>{t(`photoLabels.${String(pendingIndex)}`)}</span>}
      </div>
    </div>
  )
}
