'use client'

import { useId, type ReactNode } from 'react'

import { useDisclosure } from '../Disclosure/useDisclosure'

import styles from './Chapter.module.scss'

export function Chapter({ children }: { children?: ReactNode }) {
  const element = useDisclosure({ scrollBeforeClosing: true, blurOnPointerClose: true })
  const id = useId()

  return (
    <details ref={element} className={styles.chapter} id={`chapter-${id}`} data-chapter>
      {children}
    </details>
  )
}
