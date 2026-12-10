import type { ReactNode, Ref } from 'react'

export function MapFrame({
  children,
  ref,
  id,
  layout = 'route',
}: {
  children: ReactNode
  ref?: Ref<HTMLDivElement>
  id?: string
  layout?: 'route' | 'viewport'
}) {
  return (
    <div
      ref={ref}
      id={id}
      data-header-backdrop={layout === 'viewport' ? '' : undefined}
      className={`relative isolate w-full ${layout === 'viewport' ? 'h-[calc(100svh-var(--header-height))]' : 'aspect-square tablet:aspect-video'}`}
    >
      {children}
    </div>
  )
}
