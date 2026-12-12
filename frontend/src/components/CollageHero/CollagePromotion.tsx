import type { ReactNode } from 'react'

import { CollageArtwork } from './CollageArtwork'
import styles from './CollageHero.module.scss'

import { Heading } from '@/components/Heading/Heading'

export function CollagePromotion({
  id,
  title,
  description,
  action,
  tone = 'green',
}: {
  id?: string
  title: string
  description: string
  action: ReactNode
  tone?: 'green' | 'light'
}) {
  return (
    <section aria-labelledby={id} className={styles.promotion} data-tone={tone}>
      <CollageArtwork tone={tone} />
      <div className={styles.promotionContent}>
        <div className={styles.promotionCopy}>
          <Heading id={id} as="h2" tone={tone === 'light' ? 'brand' : 'inverse'}>
            {title}
          </Heading>
          <p className={styles.description}>{description}</p>
        </div>
        <div className={styles.action}>{action}</div>
      </div>
    </section>
  )
}
