import Image from 'next/image'

import styles from './AboutHero.module.css'
import { CollageArtwork } from '@/components/CollageHero/CollageArtwork'

import { Heading } from '@/components/Heading/Heading'
import { SignedPortrait } from '@/components/SignedPortrait/SignedPortrait'
import { SocialLinks } from '@/components/SocialLinks'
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
    <header className="relative isolate bg-cream" data-header-backdrop>
      <CollageArtwork tone="light" beneathHeader />
      <div className={styles.layout}>
        <div className={styles.copy}>
          <div className={styles.intro}>
            <Heading tone="brand" eyebrow={eyebrow}>
              {title}
            </Heading>
            <p className="page-lead text-forest">{introduction}</p>
          </div>
          <div className={styles.social}>
            <SocialLinks profiles={['instagram', 'youtube', 'plotaroute']} stackOnMobile />
          </div>
        </div>
        <figure className={styles.figure}>
          <SignedPortrait shape="rounded">
            <Image {...authorPortrait} alt={portraitAlt} preload className="object-cover" />
          </SignedPortrait>
          <figcaption className={styles.caption}>{caption}</figcaption>
        </figure>
      </div>
    </header>
  )
}
