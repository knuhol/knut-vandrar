import type { ReactNode } from 'react'

import { CollageArtwork } from './CollageArtwork'
import styles from './CollageHero.module.css'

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
    <section
      aria-labelledby={id}
      className={`${styles.promotion} isolate rounded-lg p-6 tablet:p-10 ${tone === 'light' ? 'bg-cream text-forest' : 'bg-forest text-cream'}`}
      data-tone={tone}
    >
      <CollageArtwork tone={tone} />
      <div className="flex flex-col items-start justify-between gap-copy-action desktop:flex-row desktop:items-center desktop:gap-12">
        <div className="max-w-reading">
          <Heading id={id} as="h2" tone={tone === 'light' ? 'brand' : 'inverse'}>
            {title}
          </Heading>
          <p className="mt-heading-copy">{description}</p>
        </div>
        <div className="shrink-0">{action}</div>
      </div>
    </section>
  )
}
