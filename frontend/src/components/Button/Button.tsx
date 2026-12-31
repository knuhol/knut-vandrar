'use client'

import type { ComponentProps } from 'react'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './Button.module.scss'
import { handleSectionLinkClick } from '@/navigation/sectionLink'
import { Link } from '@/i18n/navigation'

type ButtonOptions = {
  variant?:
    | 'secondary'
    | 'primary'
    | 'tertial'
    | 'primaryOutline'
    | 'creamOutline'
    | 'secondaryInverted'
    | 'beigeOutline'
  size?: 'extraSmall' | 'small' | 'medium' | 'feature' | 'large'
}

function buttonClasses(
  variant: NonNullable<ButtonOptions['variant']>,
  size: NonNullable<ButtonOptions['size']>,
) {
  return `${styles.button} ${styles[variant]} ${styles[size]}`
}

export function Button({
  variant = 'primary',
  size = 'medium',
  type = 'button',
  ...props
}: UIComponentProps<ComponentProps<'button'>> & ButtonOptions) {
  return (
    <button {...props} style={undefined} type={type} className={buttonClasses(variant, size)} />
  )
}

export function ButtonLink({
  variant = 'primary',
  size = 'medium',
  stretched = false,
  ...props
}: UIComponentProps<ComponentProps<typeof Link>> & ButtonOptions & { stretched?: boolean }) {
  return (
    <Link
      {...props}
      style={undefined}
      data-link-kind="button"
      className={`${buttonClasses(variant, size)} ${stretched ? styles.stretched : ''}`}
      onClick={(event) => {
        props.onClick?.(event)
        handleSectionLinkClick(event)
      }}
    />
  )
}

export function ExternalButtonLink({
  variant = 'primary',
  size = 'medium',
  children,
  ...props
}: UIComponentProps<ComponentProps<'a'>> & ButtonOptions) {
  return (
    <a
      {...props}
      style={undefined}
      data-link-kind="button"
      className={buttonClasses(variant, size)}
    >
      {children}
    </a>
  )
}
