import type { ReactNode } from 'react'

import styles from './MessagePage.module.scss'
import { MessagePagePhoto } from './MessagePagePhoto'

import { Container } from '@/components/Container/Container'
import { Heading } from '@/components/Heading/Heading'

export function MessagePage({
  code,
  title,
  description,
  photoLocation,
  children,
  alert = false,
}: {
  code: '404' | '500'
  title: string
  description: string
  photoLocation: string
  children: ReactNode
  alert?: boolean
}) {
  const photo = code === '404' ? 'trail' : 'camp'

  return (
    <div className={styles.story} data-page-not-found={code === '404' ? '' : undefined}>
      <div className={styles.message}>
        <Container>
          <section
            className={styles.copy}
            aria-labelledby="message-title"
            role={alert ? 'alert' : undefined}
          >
            <Heading id="message-title" tone="inverse" eyebrow={code}>
              {title}
            </Heading>
            <p className={styles.description}>{description}</p>
            {children}
          </section>
        </Container>
      </div>
      <figure className={styles.photo}>
        <MessagePagePhoto photo={photo} />
        <figcaption className={styles.caption}>
          <Container>
            <span className={styles.place}>{photoLocation}</span>
          </Container>
        </figcaption>
      </figure>
    </div>
  )
}
