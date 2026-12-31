'use client'

import { useState } from 'react'
import styles from './HomeContent.module.scss'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { imageUrl } from '@/api/images'
import type { HikeGalleryPhoto } from '@/api/hikes'

export function StoryPhoto({
  image,
}: {
  image: Pick<HikeGalleryPhoto, 'width' | 'height' | 'sources' | 'thumbnail_url' | 'alt'>
}) {
  const [failed, setFailed] = useState(false)
  const sources = image.sources?.filter((source) => source.url.trim() && source.width > 0)
  const url = image.thumbnail_url.trim() || sources?.[0]?.url
  if (failed || !url || !image.width || !image.height) {
    return null
  }

  return (
    <picture className={styles.shot}>
      {sources?.length ? (
        <source
          sizes="(max-width:640px) 18vw,104px"
          srcSet={sources
            .map(({ url, width }) => imageUrl(url) + ' ' + String(width) + 'w')
            .join(', ')}
        />
      ) : null}
      <RevealImage
        src={imageUrl(url)}
        fill
        alt={image.alt}
        fit="cover"
        unoptimized
        onError={() => {
          setFailed(true)
        }}
      />
    </picture>
  )
}
