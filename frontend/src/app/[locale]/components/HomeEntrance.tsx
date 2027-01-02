'use client'

import {
  createContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'

import { drawTrail } from './Trail/drawTrail'

export const HOME_MOTION_QUERY = '(prefers-reduced-motion: no-preference)'
const POSITIONED_REVEAL_MS = 150
const COMPASS_DELAY_MS = 120
const BATCH_SYNC_GRACE_MS = 400
type EntrancePhase = 'initial' | 'positioned' | 'scenes-ready' | 'ready' | 'complete'
export const HomeEntrancePhase = createContext<EntrancePhase>('initial')

export function decodeHomeImage(source: string) {
  const image = new window.Image()
  image.src = source

  return image.decode()
}

export function HomeEntrance({ className, children }: { className: string; children: ReactNode }) {
  const entrance = useRef<HTMLDivElement>(null)
  const stopTrail = useRef<ReturnType<typeof drawTrail> | undefined>(undefined)
  const [phase, setPhase] = useState<EntrancePhase>('initial')

  useEffect(() => {
    const home = entrance.current
    if (!home) {
      return
    }

    const motion = window.matchMedia(HOME_MOTION_QUERY)
    const imageDecodes = new WeakMap<HTMLImageElement, { source: string; settled: boolean }>()
    let frame = 0
    let positioning = false
    let sceneGraceTimer = 0
    let sceneGraceExpired = false
    let photoGraceTimer = 0
    let photoGraceExpired = false
    let disposed = false

    const imagePending = (image: HTMLImageElement) => {
      if (image.hidden) {
        return false
      }
      if (!image.complete) {
        return true
      }
      if (!image.naturalWidth) {
        return false
      }

      const source = image.currentSrc
      const previous = imageDecodes.get(image)
      if (previous?.source === source) {
        return !previous.settled
      }

      const request = { source, settled: false }
      imageDecodes.set(image, request)
      // A streamed image can finish loading before its client callback attaches.
      const settleImage = async () => {
        const decoded = await image.decode().then(
          () => true,
          () => false,
        )
        if (decoded && !disposed && image.currentSrc === source) {
          image.dataset.imageReady = ''
        }

        request.settled = true
        check()
      }
      void settleImage()

      return true
    }

    const check = () => {
      if (frame || disposed) {
        return
      }

      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (motion.matches) {
          if (!positioning && !home.querySelector('[data-home-position-pending]')) {
            const pendingScenes = home.querySelector('[data-home-scenes-pending]')
            if (!pendingScenes || sceneGraceExpired) {
              positioning = true
              setPhase('positioned')
            } else if (!sceneGraceTimer) {
              sceneGraceTimer = window.setTimeout(() => {
                sceneGraceExpired = true
                check()
              }, BATCH_SYNC_GRACE_MS)
            }
          }

          const pendingArtwork = home.querySelector(
            '[data-home-pending], [data-home-outline]:not(:has(> svg))',
          )
          const pendingImages = [
            ...home.querySelectorAll<HTMLImageElement>('[data-home-image] img'),
          ].map((image) => imagePending(image))
          const pendingHero = home.querySelector('[data-slide="active"][data-ready="false"]')
          if (home.dataset.homeScenesReady !== 'true' || pendingHero) {
            return
          }
          if (!photoGraceExpired && (pendingArtwork || pendingImages.includes(true))) {
            if (!photoGraceTimer) {
              // Give the remaining photos a short chance to join the shared reveal.
              photoGraceTimer = window.setTimeout(() => {
                photoGraceExpired = true
                check()
              }, BATCH_SYNC_GRACE_MS)
            }
            return
          }
        }

        stop()
        if (!motion.matches) {
          stopTrail.current?.()
        }
        setPhase(motion.matches ? 'ready' : 'complete')
      })
    }

    const observer = new MutationObserver(check)
    const stop = () => {
      disposed = true
      observer.disconnect()
      motion.removeEventListener('change', check)
      home.removeEventListener('load', check, true)
      home.removeEventListener('error', check, true)
      window.cancelAnimationFrame(frame)
      window.clearTimeout(sceneGraceTimer)
      window.clearTimeout(photoGraceTimer)
    }
    observer.observe(home, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'data-home-pending',
        'data-home-position-pending',
        'data-home-scenes-pending',
        'data-home-scenes-ready',
        'data-ready',
        'data-slide',
        'data-image-ready',
        'hidden',
        'src',
        'srcset',
      ],
    })
    motion.addEventListener('change', check)
    home.addEventListener('load', check, true)
    home.addEventListener('error', check, true)
    check()

    return stop
  }, [])

  useEffect(() => () => stopTrail.current?.(), [])

  useEffect(() => {
    const home = entrance.current
    if (!home || (phase !== 'positioned' && phase !== 'ready')) {
      return
    }

    let disposed = false
    let compassTimer = 0
    const finishBatch = async () => {
      if (phase === 'positioned') {
        stopTrail.current = drawTrail(home)
        const scenes = [...home.querySelectorAll('[data-home-scene-flight]')]
        const flights = scenes.flatMap((scene) => scene.getAnimations())
        await Promise.allSettled(flights.map((animation) => animation.finished))

        if (!disposed) {
          setPhase('scenes-ready')
        }

        return
      }

      const photos = [
        ...home.querySelectorAll(
          '[data-home-reveal], [data-home-outline] > svg, [data-home-image] img',
        ),
      ]
      const fading = photos
        .flatMap((photo) => photo.getAnimations())
        .filter(
          (animation) =>
            animation instanceof CSSTransition && animation.transitionProperty === 'opacity',
        )
      await Promise.allSettled(fading.map((animation) => animation.finished))

      if (!disposed) {
        compassTimer = window.setTimeout(() => {
          setPhase('complete')
        }, COMPASS_DELAY_MS)
      }
    }
    const frame = window.requestAnimationFrame(() => {
      void finishBatch()
    })

    return () => {
      disposed = true
      window.cancelAnimationFrame(frame)
      window.clearTimeout(compassTimer)
    }
  }, [phase])

  return (
    <HomeEntrancePhase value={phase}>
      <div
        ref={entrance}
        className={className}
        data-home-positioned={phase !== 'initial'}
        data-home-scenes-ready={phase !== 'initial' && phase !== 'positioned'}
        data-home-ready={phase === 'ready' || phase === 'complete'}
        data-home-compass={phase === 'complete'}
        style={
          {
            '--duration-home-positioned-reveal': `${String(POSITIONED_REVEAL_MS)}ms`,
          } as CSSProperties
        }
      >
        {children}
      </div>
    </HomeEntrancePhase>
  )
}
