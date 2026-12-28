import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { IconArrowRight } from '@tabler/icons-react'

import { HomePortraitLink } from './HomePortraitLink'
import { HeroLandscape } from './HeroLandscape'
import { HeroPhotoSlideshow } from './HeroPhotoSlideshow'
import styles from './Hero.module.scss'

import { ButtonLink } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { SignedPortrait } from '@/components/SignedPortrait/SignedPortrait'
import { SocialLinks } from '@/components/SocialLinks/SocialLinks'
import { authorPortrait, homePortraitSizes } from '@/config/authorPortrait'

export function Hero({ initialPhotoOrder }: { initialPhotoOrder: readonly number[] }) {
  const t = useTranslations('Site')

  return (
    <section className={styles.hero} data-header-backdrop>
      <link
        rel="preload"
        as="image"
        href="/brand/forest.svg#transparent-sky"
        fetchPriority="high"
      />
      <HeroLandscape />
      <div className={styles.copy}>
        <div className={styles.identity}>
          <SocialLinks profiles={['instagram', 'youtube']} />
          <div className={styles.portrait}>
            <HomePortraitLink label={t('aboutMe')}>
              <SignedPortrait shape="circle">
                <Image
                  {...authorPortrait}
                  sizes={homePortraitSizes}
                  alt=""
                  loading="eager"
                  fetchPriority="high"
                  className={styles.photo}
                />
              </SignedPortrait>
            </HomePortraitLink>
          </div>
        </div>
        <div className={styles.intro}>
          <div className={styles.introText}>
            <Heading tone="brand" eyebrow={t('heroEyebrow')}>
              {t('title')}
            </Heading>
            <p className={styles.lead}>{t('intro')}</p>
          </div>
          <ButtonLink variant="primary" href="/hikes">
            {t('explore')}
            <IconArrowRight className={styles.actionIcon} aria-hidden="true" />
          </ButtonLink>
        </div>
      </div>
      <HeroPhotoSlideshow initialPhotoOrder={initialPhotoOrder} />
    </section>
  )
}
