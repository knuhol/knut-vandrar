import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import Image from 'next/image'
import { HeroLandscape } from './HeroLandscape'
import { HomePortraitLink } from './HomePortraitLink'
import { HeroPhotoSlideshow } from './HeroPhotoSlideshow'
import { Introduction } from './Introduction'
import type { OngoingFacts } from './ongoing'
import styles from './Hero.module.scss'
import { Signature } from '@/components/Signature/Signature'
import { authorPortrait, homePortraitSizes } from '@/config/authorPortrait'

export function Hero({
  initialPhotoOrder,
  facts,
  children,
}: {
  initialPhotoOrder: readonly number[]
  facts?: OngoingFacts
  children: ReactNode
}) {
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
          <span className={styles.pin} />
          <span className={styles.crop}>
            <Image
              {...authorPortrait}
              sizes={homePortraitSizes}
              alt=""
              loading="eager"
              fetchPriority="high"
            />
          </span>
          <Signature variant="firstName" />
        </HomePortraitLink>
        <Introduction facts={facts} />
      </div>
      {children}
      <HeroLandscape />
    </section>
  )
}
