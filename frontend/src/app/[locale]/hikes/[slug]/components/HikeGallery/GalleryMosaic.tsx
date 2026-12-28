import { IconMaximize } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useMemo, type Ref } from 'react'

import styles from './GalleryMosaic.module.scss'
import { composeGallery } from './composition'

import type { HikeGalleryPhoto } from '@/api/hikes'
import { imageUrl } from '@/api/images'
import { PhotoPlaceholder } from '@/components/PhotoPlaceholder/PhotoPlaceholder'
import { RevealImage } from '@/components/RevealImage/RevealImage'

export function GalleryMosaic({
  items,
  batchSizes,
  draft,
  firstPhotoButton,
  shortcutEnabled,
  onOpen,
}: {
  items: readonly HikeGalleryPhoto[]
  batchSizes: readonly number[]
  draft: boolean
  firstPhotoButton: Ref<HTMLButtonElement>
  shortcutEnabled: boolean
  onOpen: (index: number, trigger: HTMLButtonElement) => void
}) {
  const t = useTranslations('Site.gallery')
  const layout = useMemo(() => composeGallery(items, batchSizes), [items, batchSizes])

  return (
    <div className={styles.mosaic}>
      <div className={styles.canvas} style={layout.canvas}>
        {items.map((photo, index) => {
          const tile = layout.tiles[index]
          const alt = photo.alt || t('defaultAlt')

          return (
            <button
              ref={index === 0 ? firstPhotoButton : undefined}
              key={photo.id}
              type="button"
              className={`${styles.tile} focus-inset`}
              style={tile.style}
              aria-label={t('open', { number: index + 1, description: alt })}
              aria-haspopup="dialog"
              aria-keyshortcuts={index === 0 && shortcutEnabled ? 'P' : undefined}
              onClick={(event) => {
                onOpen(index, event.currentTarget)
              }}
            >
              <PhotoPlaceholder />
              <picture className={styles.picture}>
                {photo.sources && photo.sources.length > 0 && (
                  <source
                    sizes={tile.sizes.join(', ')}
                    srcSet={photo.sources
                      .map(({ url, width }) => `${imageUrl(url, draft)} ${String(width)}w`)
                      .join(', ')}
                  />
                )}
                <RevealImage
                  src={imageUrl(photo.thumbnail_url, draft)}
                  alt={alt}
                  fill
                  fit="cover"
                  onError={(event) => {
                    event.currentTarget.hidden = true
                  }}
                  onLoad={(event) => {
                    event.currentTarget.hidden = false
                  }}
                  unoptimized
                />
              </picture>
              <span className={styles.hoverOverlay} aria-hidden="true">
                <IconMaximize
                  className={styles.expandIcon}
                  strokeWidth="var(--icon-stroke-emphasis)"
                />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
