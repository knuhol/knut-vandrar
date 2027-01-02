'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { IconArrowUpRight, IconArrowRight, IconPlayerPlay } from '@tabler/icons-react'
import styles from '../Hero/Highlights.module.scss'
import { ExternalButtonLink } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { VideoModal } from '@/components/VideoModal/VideoModal'
import type { Film } from '@/config/featuredFilm'

export function FeaturedFilm({ film }: { film: Omit<Film, 'hikeId'> }) {
  const t = useTranslations('Site.homepage')
  const [playing, setPlaying] = useState(false)
  const openedBy = useRef<HTMLButtonElement>(null)

  return (
    <div className={styles.highlight} data-film={film.videoId}>
      <button
        ref={openedBy}
        type="button"
        className={styles.target}
        data-home-action="hero_film"
        onClick={() => {
          setPlaying(true)
        }}
        aria-label={t('watchLabel', { title: film.title })}
        aria-haspopup="dialog"
      />
      <div className={styles.media} data-home-image="">
        <RevealImage
          fit="cover"
          onError={(event) => {
            event.currentTarget.hidden = true
          }}
          {...film.thumbnail}
          alt=""
          loading="eager"
          sizes="126px"
        />
        <span className={styles.play}>
          <IconPlayerPlay size={16} aria-hidden />
        </span>
      </div>
      <div>
        <small>
          {t('filmTag')} / {t('filmDuration', { minutes: film.durationMinutes })}
        </small>
        <Heading as="h2" variant="subsection">
          {film.title}
        </Heading>
        <div className={styles.filmActions}>
          <span className={styles.action}>
            {t('watchFilm')}
            <IconArrowRight size={17} aria-hidden />
          </span>
          {film.trailer && (
            <ExternalButtonLink
              data-home-action="hero_trailer"
              aria-label={t('trailerLabel')}
              size="extraSmall"
              variant="beigeOutline"
              target="_blank"
              rel="noopener noreferrer"
              href={film.trailer}
            >
              {t('trailer')}
              <IconArrowUpRight size={18} aria-hidden />
            </ExternalButtonLink>
          )}
        </div>
      </div>
      {playing && (
        <VideoModal
          videoId={film.videoId}
          title={film.title}
          onClose={() => {
            setPlaying(false)
            openedBy.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </div>
  )
}
