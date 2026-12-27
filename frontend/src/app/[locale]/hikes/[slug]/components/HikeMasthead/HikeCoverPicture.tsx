import styles from './HikeMasthead.module.scss'
import { coverSourceSet, fallbackCoverFor, type CoverSources } from '@/api/images'
import { RevealImage } from '@/components/RevealImage/RevealImage'
import { responsiveMedia } from '@/config/breakpoints'

// The 2.4:1 engraving may fill the cover by height and extend past its visible width.
const FALLBACK_SIZES = 'max(100vw, 240vh)'

export function HikeCoverPicture({
  covers,
  mountainLocation,
  title,
}: {
  covers: CoverSources | null
  mountainLocation?: boolean
  title: string
}) {
  const sources = covers ?? fallbackCoverFor(mountainLocation)

  return (
    <>
      <picture className={styles.cover} data-engraving={covers ? undefined : ''}>
        {sources.wide && (
          <source media={responsiveMedia.fullHikeCover} type="image/avif" srcSet={sources.wide} />
        )}
        {covers ? (
          <>
            <source media={responsiveMedia.fullHikeCover} srcSet={covers.full} />
            <source media={responsiveMedia.desktopHikeCover} srcSet={covers.desktop} />
          </>
        ) : (
          <source srcSet={coverSourceSet(sources)} sizes={FALLBACK_SIZES} />
        )}
        <RevealImage
          src={sources.mobile}
          alt={covers ? title : ''}
          fill
          fit="cover"
          loading="eager"
          fetchPriority="high"
          unoptimized
          sizes="100vw"
        />
      </picture>
      <div className={covers ? styles.shade : styles.engravingShade} />
      {!covers && (
        <svg className={styles.engravingFilter} width="0" height="0" aria-hidden="true">
          <filter id="hike-cover-engraving-ink">
            <feFlood floodColor="var(--engraving-ink, #858076)" floodOpacity="0.45" />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        </svg>
      )}
    </>
  )
}
