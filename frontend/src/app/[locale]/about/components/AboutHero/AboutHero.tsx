import Image from 'next/image'

import styles from './AboutHero.module.scss'
import { CollageArtwork } from '@/components/CollageHero/CollageArtwork'

import { Heading } from '@/components/Heading/Heading'
import { SignedPortrait } from '@/components/SignedPortrait/SignedPortrait'
import { SocialLinks } from '@/components/SocialLinks/SocialLinks'
import { authorPortrait } from '@/config/authorPortrait'

type AboutHeroProps = {
  eyebrow: string
  title: string
  introduction: string
  portraitAlt: string
  caption: string
}

export function AboutHero({ eyebrow, title, introduction, portraitAlt, caption }: AboutHeroProps) {
  return (
    <header className={styles.hero} data-header-backdrop>
      <CollageArtwork tone="light" beneathHeader fillHeight />
      <div className={styles.layout}>
        <div className={styles.copy}>
          <div className={`content-enter ${styles.intro}`}>
            <Heading tone="brand" eyebrow={eyebrow}>
              {title}
            </Heading>
            <p className={styles.lead}>{introduction}</p>
          </div>
          <div className={styles.social}>
            <SocialLinks profiles={['instagram', 'youtube', 'plotaroute']} stackOnMobile />
          </div>
        </div>
        <figure className={styles.figure}>
          <SignedPortrait shape="rounded">
            <Image {...authorPortrait} alt={portraitAlt} preload className={styles.portrait} />
          </SignedPortrait>
          <figcaption className={styles.caption}>{caption}</figcaption>
        </figure>
      </div>
    </header>
  )
}
