import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { IconArrowRight } from '@tabler/icons-react'

import { HomePortraitLink } from './HomePortraitLink'
import { HeroLandscape } from './HeroLandscape'
import styles from './Hero.module.scss'
import { CollageArtwork } from '@/components/CollageHero/CollageArtwork'

import { ButtonLink } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { SignedPortrait } from '@/components/SignedPortrait/SignedPortrait'
import { SocialLinks } from '@/components/SocialLinks/SocialLinks'
import { authorPortrait, homePortraitSizes } from '@/config/authorPortrait'

export function Hero() {
  const t = useTranslations('Site')

  return (
    <section className={styles.hero} data-header-backdrop>
      <link
        rel="preload"
        as="image"
        href="/brand/forest.svg#transparent-sky"
        fetchPriority="high"
      />
      <CollageArtwork tone="light" beneathHeader />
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
          <Heading tone="brand" eyebrow={t('heroEyebrow')}>
            {t('title')}
          </Heading>
          <p className={styles.lead}>{t('intro')}</p>
          <ButtonLink variant="primary" href="/hikes">
            {t('explore')}
            <IconArrowRight className={styles.actionIcon} aria-hidden="true" />
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}
