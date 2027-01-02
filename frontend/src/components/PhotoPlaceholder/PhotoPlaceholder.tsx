import styles from './PhotoPlaceholder.module.scss'

import { BrandMarkArtwork } from '@/brand/WordmarkArtwork'

const colors = { forest: 'currentColor', sage: 'currentColor', accent: 'currentColor' }

export function PhotoPlaceholder({
  hold = false,
  portrait = false,
}: {
  hold?: boolean
  portrait?: boolean
}) {
  return (
    <span
      className={styles.placeholder}
      aria-hidden="true"
      data-hold-reveal={hold ? '' : undefined}
      data-portrait={portrait ? '' : undefined}
    >
      <svg viewBox="0 0 112 73" className={styles.mark}>
        <g>
          <BrandMarkArtwork colors={colors} />
        </g>
      </svg>
    </span>
  )
}
