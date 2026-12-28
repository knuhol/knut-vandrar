import type { ComponentProps, ReactNode } from 'react'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './Heading.module.scss'

type HeadingVariant =
  'caption' | 'label' | 'body' | 'lead' | 'subsection' | 'minor' | 'section' | 'page' | 'hero'
const defaults = { h1: 'page', h2: 'section', h3: 'subsection' } as const

export function Heading({
  as: Tag = 'h1',
  variant = defaults[Tag],
  tone = 'default',
  eyebrow,
  ...props
}: UIComponentProps<ComponentProps<'h1'>> & {
  as?: keyof typeof defaults
  variant?: HeadingVariant
  tone?: 'default' | 'brand' | 'inverse'
  eyebrow?: ReactNode
}) {
  const heading = (
    <Tag
      {...props}
      style={undefined}
      className={`${styles.heading} ${styles[variant]} ${tone === 'default' ? '' : styles[tone]}`}
    />
  )

  if (eyebrow == null || eyebrow === false) {
    return heading
  }

  return (
    <div className={styles.group}>
      <p className={styles.eyebrow} data-inverse={tone === 'inverse' || undefined}>
        <span aria-hidden="true" className={styles.rule} />
        <span>{eyebrow}</span>
      </p>
      {heading}
    </div>
  )
}
