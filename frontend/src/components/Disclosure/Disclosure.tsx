'use client'

import type { ReactNode } from 'react'

import { useDisclosure } from './useDisclosure'

import styles from './Disclosure.module.scss'

export function Disclosure({ children }: { children: ReactNode }) {
  const element = useDisclosure()

  return (
    <details ref={element} className={styles.disclosure}>
      {children}
    </details>
  )
}
