import styles from './HikeMasthead.module.scss'
import type { CoverSources } from '@/api/images'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { responsiveMedia } from '@/config/breakpoints'

const LAKE_ENGRAVING = '/assets/swedish-lake-engraving-sunburst.png'

export function HikeCoverPicture({
  covers,
  title,
}: {
  covers: CoverSources | null
  title: string
}) {
  return (
    <picture className={styles.cover} data-engraving={covers ? undefined : ''}>
      {covers && (
        <>
          {covers.wide && (
            <source media={responsiveMedia.fullHikeCover} type="image/avif" srcSet={covers.wide} />
          )}
          <source media={responsiveMedia.fullHikeCover} srcSet={covers.full} />
          <source media={responsiveMedia.desktopHikeCover} srcSet={covers.desktop} />
        </>
      )}
      <RevealImage
        src={covers?.mobile ?? LAKE_ENGRAVING}
        alt={covers ? title : ''}
        fill
        fit="cover"
        loading="eager"
        fetchPriority="high"
        unoptimized
        sizes="100vw"
      />
    </picture>
  )
}
