'use client'

import styles from './HomeContent.module.scss'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { imageUrl } from '@/api/images'
import type { HikeGalleryPhoto } from '@/api/hikes'

export function StoryPhoto({
  image,
}: {
  image: Pick<HikeGalleryPhoto, 'width' | 'height' | 'sources' | 'thumbnail_url' | 'alt'>
}) {
  const sources = image.sources?.filter((source) => source.url.trim() && source.width > 0)
  const url = image.thumbnail_url.trim() || sources?.[0]?.url
  if (!url || !image.width || !image.height) {
    return null
  }

  return (
    <picture className={styles.shot} data-home-image="">
      {sources?.length ? (
        <source
          sizes="(max-width:640px) 18vw,104px"
          srcSet={sources
            .map(({ url, width }) => imageUrl(url) + ' ' + String(width) + 'w')
            .join(', ')}
        />
      ) : null}
      <RevealImage
        key={url}
        src={imageUrl(url)}
        fill
        alt={image.alt}
        loading="eager"
        fit="cover"
        unoptimized
        onError={(event) => {
          event.currentTarget.hidden = true
        }}
      />
    </picture>
  )
}
