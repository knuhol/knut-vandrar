'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'

import { heroPhotos } from './homeHeroPhotos'
import styles from './Hero.module.scss'
import { imageUrl } from '@/api/images'
import { responsiveMedia } from '@/config/breakpoints'

export function HeroPhotoSlideshow() {
  const t = useTranslations('Site.heroPhotos')
  const locale = useLocale()
  const [active, setActive] = useState(0)
  const [previous, setPrevious] = useState<number>()
  const [pending, setPending] = useState<number>()
  const [failed, setFailed] = useState<number[]>([])
  const available = heroPhotos.map((_, index) => index).filter((index) => !failed.includes(index))
  const slides = [...new Set([previous, active, pending])].filter(
    (index): index is number => index !== undefined && !failed.includes(index),
  )

  function browse(step: number) {
    if (pending !== undefined || available.length < 2) {
      return
    }

    const current = available.indexOf(active)
    const next = current < 0 && step < 0 ? -1 : current + step
    const index = available[(next + available.length) % available.length]
    if (index === previous) {
      setPrevious(active)
      setActive(index)

      return
    }

    setPending(index)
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
          const inactiveState = index === pending ? 'pending' : 'previous'
          const state = index === active ? 'active' : inactiveState

          return (
            <picture
              key={photo.id}
              className={styles.slide}
              data-slide={state}
              data-transition={previous !== undefined || undefined}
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
                  if (index === pending) {
                    setPrevious(active)
                    setActive(index)
                    setPending(undefined)
                  }
                }}
                onError={() => {
                  setFailed((current) => [...current, index])
                  if (index !== active && index !== pending) {
                    return
                  }

                  if (index === pending && !failed.includes(active)) {
                    setPending(undefined)
                  } else if (
                    previous !== undefined &&
                    previous !== index &&
                    !failed.includes(previous)
                  ) {
                    setActive(previous)
                    setPrevious(undefined)
                    setPending(undefined)
                  } else {
                    setPending(available.find((candidate) => candidate !== index))
                  }
                }}
              />
            </picture>
          )
        })}
      </div>
      {available.length > 1 && (
        <div className={styles.photoControls} role="group" aria-label={t('label')}>
          <button
            type="button"
            aria-label={t('previous')}
            onClick={() => {
              browse(-1)
            }}
          >
            <IconChevronLeft aria-hidden="true" />
          </button>
          <span aria-live="polite">
            {t('position', { current: available.indexOf(active) + 1, total: available.length })}
          </span>
          <button
            type="button"
            aria-label={t('next')}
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
