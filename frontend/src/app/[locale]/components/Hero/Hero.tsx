import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { HeroLandscape } from './HeroLandscape'
import { HomePortraitLink } from './HomePortraitLink'
import { HeroPhotoSlideshow } from './HeroPhotoSlideshow'
import { Introduction } from './Introduction'
import type { OngoingFacts } from './ongoing'
import styles from './Hero.module.scss'
import homeStyles from '../../Home.module.scss'
import { Signature } from '@/components/Signature/Signature'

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
      className={`${styles.hero} ${homeStyles.imageMotion}`}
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
      <HeroLandscape />
    </section>
  )
}
