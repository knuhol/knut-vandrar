'use client'

import type { ComponentProps } from 'react'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './Pill.module.scss'
import { handleSectionLinkClick } from '@/navigation/sectionLink'
import { Link } from '@/i18n/navigation'

export function Pill({ type = 'button', ...props }: UIComponentProps<ComponentProps<'button'>>) {
  return <button {...props} style={undefined} type={type} className={styles.pill} />
}

export function PillLink({ onClick, ...props }: UIComponentProps<ComponentProps<typeof Link>>) {
  return (
    <Link
      {...props}
      style={undefined}
      data-link-kind="pill"
      className={styles.pill}
      onClick={(event) => {
        onClick?.(event)
        handleSectionLinkClick(event)
      }}
    />
  )
}
