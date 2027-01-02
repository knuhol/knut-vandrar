'use client'

import { useContext, type ReactNode } from 'react'

import { HomeEntrancePhase } from '../HomeEntrance'
import styles from './Hero.module.scss'

import { PhotoPlaceholder } from '@/components/PhotoPlaceholder/PhotoPlaceholder'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { authorPortrait, homePortraitSizes } from '@/config/authorPortrait'
import { Link } from '@/i18n/navigation'
import { prefetchAuthorPortrait } from '@/navigation/prefetchAuthorPortrait'

export function HomePortraitLink({ label, children }: { label: string; children: ReactNode }) {
  const entrancePhase = useContext(HomeEntrancePhase)
  const entranceReady = entrancePhase === 'ready' || entrancePhase === 'complete'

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
      <span className={styles.crop} data-home-image="">
        <PhotoPlaceholder hold={!entranceReady} portrait />
        <RevealImage
          {...authorPortrait}
          sizes={homePortraitSizes}
          alt=""
          loading="eager"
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
