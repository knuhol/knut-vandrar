'use client'

import { createContext, useEffect, useRef, useState, type ReactNode } from 'react'

export const HOME_MOTION_QUERY = '(prefers-reduced-motion: no-preference)'
export const HomeEntranceReady = createContext(false)

export function decodeHomeImage(source: string) {
  const image = new window.Image()
  image.src = source

  return image.decode()
}

export function HomeEntrance({ className, children }: { className: string; children: ReactNode }) {
  const entrance = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const home = entrance.current
    if (!home) {
      return
    }

    const motion = window.matchMedia(HOME_MOTION_QUERY)
    const imageDecodes = new WeakMap<HTMLImageElement, { source: string; settled: boolean }>()
    let frame = 0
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
          const pendingArtwork = home.querySelector(
            '[data-home-pending], [data-home-outline]:not(:has(> svg))',
          )
          const pendingImages = [
            ...home.querySelectorAll<HTMLImageElement>('[data-home-image] img'),
          ].map((image) => imagePending(image))
          if (pendingArtwork || pendingImages.includes(true)) {
            return
          }
        }

        stop()
        setReady(true)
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
    }
    observer.observe(home, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-home-pending', 'data-image-ready', 'hidden', 'src', 'srcset'],
    })
    motion.addEventListener('change', check)
    home.addEventListener('load', check, true)
    home.addEventListener('error', check, true)
    check()

    return stop
  }, [])

  return (
    <HomeEntranceReady value={ready}>
      <div ref={entrance} className={className} data-home-ready={ready}>
        {children}
      </div>
    </HomeEntranceReady>
  )
}
