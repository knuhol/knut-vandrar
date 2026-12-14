'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'

import type { ComponentProps } from 'react'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './DropdownSurface.module.scss'

type SurfaceProps = UIComponentProps<
  Pick<
    ComponentProps<typeof DropdownMenu.Content>,
    'align' | 'sideOffset' | 'onCloseAutoFocus' | 'children'
  >
>

export function DropdownSurface({ align, sideOffset, onCloseAutoFocus, children }: SurfaceProps) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        sideOffset={sideOffset}
        onCloseAutoFocus={onCloseAutoFocus}
        data-keyboard-focus-only=""
        className={styles.surface}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  )
}
