'use client'

import type { ReactNode } from 'react'

import styles from './Hero.module.scss'

import { RevealImage } from '@/components/RevealImage/RevealImage'
import { authorPortrait, homePortraitSizes } from '@/config/authorPortrait'
import { Link } from '@/i18n/navigation'
import { prefetchAuthorPortrait } from '@/navigation/prefetchAuthorPortrait'

export function HomePortraitLink({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Link
      href="/about"
      aria-label={label}
      data-link-kind="portrait"
      data-home-action="hero_portrait"
      onPointerEnter={prefetchAuthorPortrait}
      onFocus={prefetchAuthorPortrait}
      className={styles.portraitLink}
    >
      <span className={styles.pin} />
      <span className={styles.crop}>
        <RevealImage
          {...authorPortrait}
          sizes={homePortraitSizes}
          alt=""
          fit="cover"
          onError={(event) => {
            event.currentTarget.hidden = true
          }}
        />
      </span>
      {children}
    </Link>
  )
}
