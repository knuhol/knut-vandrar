import type { ReactNode } from 'react'

import type { HikeSectionId } from '../hikeSections'

import { Heading } from '@/components/Heading/Heading'

export function HikeSection({
  id,
  title,
  meta,
  introduction,
  beforeTitle,
  children,
  as: Tag = 'section',
  heading = 'visible',
}: {
  id: HikeSectionId
  title: string
  meta?: ReactNode
  introduction?: string
  beforeTitle?: ReactNode
  children: ReactNode
  as?: 'section' | 'article'
  heading?: 'visible' | 'hidden' | 'prominent'
}) {
  return (
    <Tag id={id} className="min-w-0" aria-labelledby={`${id}-title`}>
      <div className={heading === 'hidden' ? 'sr-only' : 'mb-section-content'}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="min-w-0">
            {beforeTitle && <div className="mb-2">{beforeTitle}</div>}
            <Heading
              as="h2"
              id={`${id}-title`}
              variant={heading === 'prominent' ? 'section' : 'subsection'}
              tone="brand"
            >
              {title}
            </Heading>
          </div>
          {meta && <div className="text-sm text-muted">{meta}</div>}
        </div>
        {introduction && (
          <p className="mt-heading-copy max-w-reading text-base text-forest">{introduction}</p>
        )}
      </div>
      {children}
    </Tag>
  )
}
