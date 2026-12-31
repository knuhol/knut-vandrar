'use client'

import type { ReactNode } from 'react'

import styles from './Hero.module.scss'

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
      {children}
    </Link>
  )
}
