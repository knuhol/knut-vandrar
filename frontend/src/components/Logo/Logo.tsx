import type { SVGProps } from 'react'

import type { UIComponentProps } from '../uiComponentProps'
import styles from './Logo.module.scss'
import { WordmarkArtwork, WORDMARK_VIEW_BOX } from '@/brand/WordmarkArtwork'
import { messages } from '@/i18n/messages'
import { routing, type Locale } from '@/i18n/routing'

type LogoProps = UIComponentProps<Omit<SVGProps<SVGSVGElement>, 'children'>> & {
  variant?: 'standard' | 'light' | 'monochromatic' | 'monochromaticOrange' | 'monochromaticForest'
  size?: 'default' | 'compact' | 'header' | 'icon'
  locale?: Locale
}

export function Logo({
  variant = 'standard',
  size = 'default',
  locale = routing.defaultLocale,
  ...props
}: LogoProps) {
  const colors = {
    standard: {
      forest: 'var(--color-forest)',
      sage: 'var(--color-sage)',
      accent: 'var(--color-orange)',
    },
    light: {
      forest: 'var(--color-sage)',
      sage: 'var(--color-cream)',
      accent: 'var(--color-orange)',
    },
    monochromatic: { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' },
    monochromaticOrange: {
      forest: 'var(--color-orange-dark)',
      sage: 'var(--color-orange-dark)',
      accent: 'var(--color-orange-dark)',
    },
    monochromaticForest: {
      forest: 'var(--color-forest-dark)',
      sage: 'var(--color-forest-dark)',
      accent: 'var(--color-forest-dark)',
    },
  }[variant]

  return (
    <svg
      viewBox={size === 'icon' ? '0 0 112 73' : WORDMARK_VIEW_BOX}
      width={size === 'icon' ? 112 : 654}
      height={73}
      role="img"
      aria-label={messages[locale].Site.brand}
      {...props}
      style={undefined}
      className={`${styles.logo} ${styles[size]}`}
    >
      <WordmarkArtwork colors={colors} />
    </svg>
  )
}
