import type { ReactNode } from 'react'

import styles from './MessagePage.module.scss'

import { Heading } from '@/components/Heading/Heading'

export function MessagePage({
  code,
  title,
  description,
  children,
  alert = false,
}: {
  code: string
  title: string
  description: string
  children: ReactNode
  alert?: boolean
}) {
  return (
    <div className={styles.background}>
      <section
        className={styles.panel}
        aria-labelledby="message-title"
        role={alert ? 'alert' : undefined}
      >
        <p className={styles.code}>{code}</p>
        <div className={styles.heading}>
          <Heading id="message-title" tone="brand">
            {title}
          </Heading>
        </div>
        <p className={styles.description}>{description}</p>
        {children}
      </section>
    </div>
  )
}
