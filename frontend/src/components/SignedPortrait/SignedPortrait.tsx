import type { ReactNode } from 'react'

import { Signature } from '../Signature/Signature'

import styles from './SignedPortrait.module.scss'

export function SignedPortrait({
  shape,
  children,
}: {
  shape: 'circle' | 'rounded'
  children: ReactNode
}) {
  return (
    <span className={`${styles.composition} ${styles[shape]}`}>
      <span className={styles.photo}>{children}</span>
      <span className={styles.signature}>
        <Signature
          variant="fullName"
          firstNameColor="var(--color-ink)"
          surnameColor="var(--color-forest)"
        />
      </span>
      <span className={styles.clippedInk}>
        <span className={styles.signature}>
          <Signature variant="fullName" />
        </span>
      </span>
    </span>
  )
}
