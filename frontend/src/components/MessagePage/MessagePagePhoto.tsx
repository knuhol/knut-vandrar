'use client'

import Image from 'next/image'

import styles from './MessagePage.module.scss'

import { responsiveMedia } from '@/config/breakpoints'

const PHOTO_ROOT = '/brand/error-pages'

function photoSources(photo: 'trail' | 'camp', crop: 'wide' | 'mobile', widths: number[]) {
  return widths
    .map((width) => {
      const pixels = String(width)
      return `${PHOTO_ROOT}/${photo}-${crop}-${pixels}.webp ${pixels}w`
    })
    .join(', ')
}

export function MessagePagePhoto({ photo }: { photo: 'trail' | 'camp' }) {
  return (
    <picture className={styles.picture}>
      <source
        media={responsiveMedia.desktop}
        srcSet={photoSources(photo, 'wide', [1200, 1600, 2400, 3200])}
        sizes="100vw"
      />
      <source srcSet={photoSources(photo, 'mobile', [480, 840, 1440, 1920])} sizes="100vw" />
      <Image
        src={`${PHOTO_ROOT}/${photo}-mobile-840.webp`}
        alt=""
        className={styles.image}
        fill
        unoptimized
        loading="eager"
        onError={(event) => {
          event.currentTarget.hidden = true
        }}
        onLoadCapture={(event) => {
          event.currentTarget.hidden = false
        }}
      />
    </picture>
  )
}
