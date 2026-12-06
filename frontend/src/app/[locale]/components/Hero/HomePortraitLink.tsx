'use client'

import type { ReactNode } from 'react'

import { Link } from '@/i18n/navigation'
import { prefetchAuthorPortrait } from '@/navigation/prefetchAuthorPortrait'

export function HomePortraitLink({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Link
      href="/about"
      aria-label={label}
      data-link-kind="portrait"
      onPointerEnter={prefetchAuthorPortrait}
      onFocus={prefetchAuthorPortrait}
      className="card-interactive block rounded-full [--focus-outline-offset:calc(var(--spacing)*1.5)]"
    >
      {children}
    </Link>
  )
}
