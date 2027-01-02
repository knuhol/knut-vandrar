'use client'

import {
  createContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'

export const HOME_MOTION_QUERY = '(prefers-reduced-motion: no-preference)'
const POSITIONED_REVEAL_MS = 300
type EntrancePhase = 'initial' | 'positioned' | 'ready'
export const HomeEntrancePhase = createContext<EntrancePhase>('initial')

export function decodeHomeImage(source: string) {
  const image = new window.Image()
  image.src = source

  return image.decode()
}

export function HomeEntrance({ className, children }: { className: string; children: ReactNode }) {
  const entrance = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<EntrancePhase>('initial')

  useEffect(() => {
    const home = entrance.current
    if (!home) {
      return
    }

    const motion = window.matchMedia(HOME_MOTION_QUERY)
    const imageDecodes = new WeakMap<HTMLImageElement, { source: string; settled: boolean }>()
    let frame = 0
    let positionedTimer = 0
    let positioned = false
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
          if (!positionedTimer && !home.querySelector('[data-home-position-pending]')) {
            setPhase('positioned')
            positionedTimer = window.setTimeout(() => {
              positioned = true
              check()
            }, POSITIONED_REVEAL_MS)
          }

          const pendingArtwork = home.querySelector(
            '[data-home-pending], [data-home-outline]:not(:has(> svg))',
          )
          const pendingImages = [
            ...home.querySelectorAll<HTMLImageElement>('[data-home-image] img'),
          ].map((image) => imagePending(image))
          if (!positioned || pendingArtwork || pendingImages.includes(true)) {
            return
          }
        }

        stop()
        setPhase('ready')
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
      window.clearTimeout(positionedTimer)
    }
    observer.observe(home, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'data-home-pending',
        'data-home-position-pending',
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

  return (
    <HomeEntrancePhase value={phase}>
      <div
        ref={entrance}
        className={className}
        data-home-positioned={phase !== 'initial'}
        data-home-ready={phase === 'ready'}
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
