import type { ReactNode } from 'react'

import type { UIComponentProps } from './uiComponentProps'

export function Container({
  children,
  gutter = 'standard',
}: UIComponentProps<{ children: ReactNode; gutter?: 'standard' | 'wide' }>) {
  const width =
    gutter === 'wide'
      ? 'w-[calc(100%-var(--spacing-wide-gutter)*2)] tablet:w-[calc(100%-var(--spacing-wide-gutter-tablet)*2)] desktop:w-[calc(100%-var(--spacing-wide-gutter-desktop)*2)]'
      : 'w-full px-content-gutter tablet:px-content-gutter-tablet'
  return <div className={`mx-auto max-w-page ${width}`}>{children}</div>
}
