'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import styles from './VideoModal.module.scss'

import { MediaModal } from '@/components/MediaModal/MediaModal'

export function VideoModal({ videoId, onClose }: { videoId: string; onClose: () => void }) {
  const t = useTranslations('Site')
  const [loaded, setLoaded] = useState(false)

  return (
    <MediaModal
      title={t('resourceTitles.youtube_video')}
      closeLabel={t('closeVideo')}
      onClose={onClose}
    >
      <div className={styles.video} aria-busy={!loaded}>
        {!loaded && (
          <div className={styles.status} role="status">
            <div className={styles.loadingBar} aria-hidden="true" />
            <span>{t('videoLoading')}</span>
          </div>
        )}
        <iframe
          className={styles.player}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`}
          title={t('resourceTitles.youtube_video')}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          onLoad={() => {
            setLoaded(true)
          }}
        />
      </div>
    </MediaModal>
  )
}
