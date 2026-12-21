import styles from './HikeMasthead.module.scss'
import type { CoverSources } from '@/api/images'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { responsiveMedia } from '@/config/breakpoints'

const LAKE_SMALL = '/assets/swedish-lake-engraving-960.png'
const LAKE_MEDIUM = '/assets/swedish-lake-engraving-1920.png'
const LAKE_LARGE = '/assets/swedish-lake-engraving-3840.png'

export function HikeCoverPicture({
  covers,
  title,
}: {
  covers: CoverSources | null
  title: string
}) {
  return (
    <picture className={styles.cover} data-engraving={covers ? undefined : ''}>
      {covers?.wide && (
        <source media={responsiveMedia.fullHikeCover} type="image/avif" srcSet={covers.wide} />
      )}
      <source media={responsiveMedia.fullHikeCover} srcSet={covers?.full ?? LAKE_LARGE} />
      <source
        media={responsiveMedia.desktopHikeCover}
        srcSet={covers?.desktop ?? `${LAKE_MEDIUM} 1920w, ${LAKE_LARGE} 3840w`}
        sizes={covers ? undefined : '100vw'}
      />
      {!covers && <source srcSet={`${LAKE_SMALL} 960w, ${LAKE_MEDIUM} 1920w`} sizes="100vw" />}
      <RevealImage
        src={covers?.mobile ?? LAKE_SMALL}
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
