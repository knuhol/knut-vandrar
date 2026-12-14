import { IconExternalLink } from '@tabler/icons-react'

import type { ReactNode } from 'react'

import styles from './InfoCard.module.scss'

export function InfoCard({
  icon,
  title,
  href,
  description,
  onClick,
  onActivate,
  expanded,
  emphasis = 'standard',
}: {
  icon: ReactNode
  title: string
  href?: string
  description: string
  onActivate?: () => void
  onClick?: () => void
  expanded?: boolean
  emphasis?: 'standard' | 'film'
}) {
  const interactive = Boolean(href || onClick)

  let Tag: 'button' | 'a' | 'article'
  if (interactive) {
    if (onClick) {
      Tag = 'button'
    } else {
      Tag = 'a'
    }
  } else {
    Tag = 'article'
  }

  return (
    <Tag
      href={interactive && !onClick ? href : undefined}
      target={interactive && !onClick ? '_blank' : undefined}
      rel={interactive && !onClick ? 'noopener noreferrer' : undefined}
      type={onClick ? 'button' : undefined}
      onClick={
        interactive
          ? () => {
              onActivate?.()
              onClick?.()
            }
          : undefined
      }
      onAuxClick={
        interactive && href && !onClick
          ? (event) => {
              if (event.button === 1) {
                onActivate?.()
              }
            }
          : undefined
      }
      aria-expanded={onClick ? expanded : undefined}
      aria-haspopup={onClick ? 'dialog' : undefined}
      data-link-kind={interactive ? 'card' : undefined}
      className={styles.card}
      data-emphasis={emphasis}
    >
      <span className={styles.icon}>{icon}</span>
      <span className={styles.copy}>
        <span className={styles.title}>{title}</span>
        <span className={styles.description}>{description}</span>
      </span>
      {interactive && !onClick && (
        <IconExternalLink className={styles.externalIcon} aria-hidden="true" />
      )}
    </Tag>
  )
}
