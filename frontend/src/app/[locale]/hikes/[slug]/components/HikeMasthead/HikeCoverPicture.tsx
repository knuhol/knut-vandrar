'use client'

import { useEffect, useRef, useState } from 'react'

import styles from './HikeMasthead.module.scss'
import type { CoverSources } from '@/api/images'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { responsiveMedia } from '@/config/breakpoints'

const LAKE_SMALL = '/assets/swedish-lake-engraving-960.png'
const LAKE_MEDIUM = '/assets/swedish-lake-engraving-1920.png'
const LAKE_LARGE = '/assets/swedish-lake-engraving-3840.png'
const LAKE_ASPECT_RATIO = 960 / 400
const LAKE_SRC_SET = `${LAKE_SMALL} 960w, ${LAKE_MEDIUM} 1920w, ${LAKE_LARGE} 3840w`

export function HikeCoverPicture({
  covers,
  title,
}: {
  covers: CoverSources | null
  title: string
}) {
  const picture = useRef<HTMLPictureElement>(null)
  // The cover includes the header and is at least one small viewport tall.
  const [lakeSizes, setLakeSizes] = useState(`max(100vw, ${String(LAKE_ASPECT_RATIO * 100)}svh)`)
  const engraved = !covers

  useEffect(() => {
    const element = picture.current
    if (!engraved || !element || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(([{ contentRect }]) => {
      // The landscape can be wider than the visible box when it scales to fill its height.
      const sourceWidth = Math.max(contentRect.width, contentRect.height * LAKE_ASPECT_RATIO)
      setLakeSizes(`${String(Math.ceil(sourceWidth))}px`)
    })
    observer.observe(element)

    return () => {
      observer.disconnect()
    }
  }, [engraved])

  return (
    <picture ref={picture} className={styles.cover} data-engraving={engraved ? '' : undefined}>
      {covers ? (
        <>
          {covers.wide && (
            <source media={responsiveMedia.fullHikeCover} type="image/avif" srcSet={covers.wide} />
          )}
          <source media={responsiveMedia.fullHikeCover} srcSet={covers.full} />
          <source media={responsiveMedia.desktopHikeCover} srcSet={covers.desktop} />
        </>
      ) : (
        <source srcSet={LAKE_SRC_SET} sizes={lakeSizes} />
      )}
      <RevealImage
        src={covers?.mobile ?? LAKE_SMALL}
        alt={covers ? title : ''}
        fill
        fit="cover"
        loading="eager"
        fetchPriority="high"
        unoptimized
        sizes="100vw"
      />
    </picture>
  )
}
