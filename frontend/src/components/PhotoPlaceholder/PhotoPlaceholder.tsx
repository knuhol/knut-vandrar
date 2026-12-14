import styles from './PhotoPlaceholder.module.scss'

import { BrandMarkArtwork } from '@/brand/WordmarkArtwork'

const colors = { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' }

export function PhotoPlaceholder() {
  return (
    <span className={styles.placeholder} aria-hidden="true">
      <svg viewBox="0 0 112 73" className={styles.mark}>
        <BrandMarkArtwork colors={colors} />
      </svg>
    </span>
  )
}
