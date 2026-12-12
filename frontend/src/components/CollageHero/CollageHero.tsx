import type { ReactNode } from 'react'

import { CollageArtwork } from './CollageArtwork'
import styles from './CollageHero.module.scss'

export function CollageHero({
  children,
  media,
  tone = 'green',
  placement = 'feature',
  mediaOnMobile = false,
}: {
  children: ReactNode
  media?: ReactNode
  tone?: 'green' | 'light'
  placement?: 'feature' | 'map'
  mediaOnMobile?: boolean
}) {
  return (
    <div
      className={styles.hero}
      data-tone={tone}
      data-placement={placement}
      data-split={media ? '' : undefined}
      data-mobile-media={mediaOnMobile ? '' : undefined}
    >
      <CollageArtwork tone={tone} />
      <div className={styles.copy}>{children}</div>
      {media && <div className={styles.media}>{media}</div>}
    </div>
  )
}
