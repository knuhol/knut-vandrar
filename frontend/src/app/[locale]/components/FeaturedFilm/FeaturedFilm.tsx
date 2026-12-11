'use client'

import type { MouseEvent } from 'react'
import { useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { IconPlayerPlayFilled } from '@tabler/icons-react'

import styles from './FeaturedFilm.module.css'

import { Button, ExternalButtonLink } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { CollageHero } from '@/components/CollageHero/CollageHero'
import { VideoModal } from '@/components/VideoModal/VideoModal'

export function FeaturedFilm({
  videoId,
  thumbnail,
  trailer,
}: {
  videoId: string
  thumbnail: string
  trailer?: string
}) {
  const t = useTranslations('Site.hikeCollection')
  const [playing, setPlaying] = useState(false)
  const openedBy = useRef<HTMLButtonElement>(null)

  function play(event: MouseEvent<HTMLButtonElement>) {
    openedBy.current = event.currentTarget
    setPlaying(true)
  }

  return (
    <>
      <CollageHero
        mediaOnMobile
        media={
          <button
            type="button"
            className={styles.thumbnail}
            onClick={play}
            aria-label={t('watchFilm')}
            aria-haspopup="dialog"
          >
            <Image
              src={thumbnail}
              alt=""
              fill
              sizes="(max-width: 640px) 100vw, 620px"
              className="object-cover"
            />
            <span className={styles.play}>
              <IconPlayerPlayFilled className="size-6" aria-hidden="true" />
            </span>
          </button>
        }
      >
        <Heading as="h2" tone="inverse" eyebrow={t('filmEyebrow')}>
          {t('filmTitle')}
        </Heading>
        <p>{t('filmDescription')}</p>
        <div className={styles.actions}>
          <div className={styles.actionButtons}>
            <Button size="feature" onClick={play} aria-haspopup="dialog">
              {t('watchFilm')}
            </Button>
            {trailer && (
              <ExternalButtonLink
                size="feature"
                variant="primaryOutline"
                href={trailer}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('watchTrailer')}
              </ExternalButtonLink>
            )}
          </div>
        </div>
      </CollageHero>
      {playing && (
        <VideoModal
          videoId={videoId}
          onClose={() => {
            setPlaying(false)
            openedBy.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}
