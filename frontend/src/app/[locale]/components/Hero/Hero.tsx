import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { CompassArtwork, TrailCueLabel } from './HeroCueArtwork'
import { HeroLandscape } from './HeroLandscape'
import { HomePortraitLink } from './HomePortraitLink'
import { HeroPhotoSlideshow } from './HeroPhotoSlideshow'
import { Introduction } from './Introduction'
import type { OngoingFacts } from './ongoing'
import styles from './Hero.module.scss'
import { Signature } from '@/components/Signature/Signature'
import type { Locale } from '@/i18n/routing'

export function Hero({
  initialPhotoOrder,
  facts,
  children,
}: {
  initialPhotoOrder: readonly number[]
  facts?: OngoingFacts
  children: ReactNode
}) {
  const locale = useLocale() as Locale
  const t = useTranslations('Site.homepage')

  return (
    <section
      className={styles.hero}
      data-header-backdrop
      data-hero=""
      data-ongoing={Boolean(facts)}
    >
      <HeroPhotoSlideshow initialPhotoOrder={initialPhotoOrder} />
      <div className={styles.copy} data-intro="">
        <HomePortraitLink label={t('about')}>
          <Signature variant="firstName" />
        </HomePortraitLink>
        <Introduction facts={facts} />
      </div>
      {children}
      <HeroLandscape compass={<CompassArtwork />} label={<TrailCueLabel locale={locale} />} />
    </section>
  )
}
