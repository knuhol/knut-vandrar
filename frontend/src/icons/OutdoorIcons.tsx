import { createElement, forwardRef } from 'react'
import type { IconProps } from '@tabler/icons-react'

export type OutlineShape =
  readonly ['path', { d: string }] | readonly ['circle', { cx: number; cy: number; r: number }]

export const OUTLINE_VIEW_BOX_SIZE = 24
export const OUTLINE_STROKE = 2

function createOutlineIcon(name: string, shapes: readonly OutlineShape[]) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function OutlineIcon(
    {
      size = OUTLINE_VIEW_BOX_SIZE,
      color = 'currentColor',
      stroke = OUTLINE_STROKE,
      title,
      children,
      ...props
    },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        {title && <title>{title}</title>}
        {shapes.map(([tag, attributes]) =>
          createElement(tag, { ...attributes, key: JSON.stringify(attributes) }),
        )}
        {children}
      </svg>
    )
  })

  Icon.displayName = name

  return { Icon, shapes }
}

const building = ['path', { d: 'M3 10.2L12 3.9L21 10.2M4.8 9.3V20.1H19.2V9.3' }] as const

export const windshelter = createOutlineIcon('IconWindshelter', [
  ['path', { d: 'M4.125 11.125L19.875 4.125M5.875 10.25V19.875H19.875' }],
])
export const wildernessHut = createOutlineIcon('IconWildernessHut', [building])
export const wildernessHutPaid = createOutlineIcon('IconWildernessHutPaid', [
  building,
  ['circle', { cx: 10.2, cy: 12, r: 2.25 }],
  ['path', { d: 'M12 13.8L15.6 17.4M13.8 15.6L15.6 13.8' }],
])
export const mountainHut = createOutlineIcon('IconMountainHut', [
  building,
  ['path', { d: 'M7.5 10.2V17.4M16.5 10.2V17.4M7.5 12H16.5M7.5 15.6H16.5' }],
])
export const mountainStation = createOutlineIcon('IconMountainStation', [
  building,
  ['path', { d: 'M7.5 12V17.4M7.5 15.6H16.5V17.4M10.2 13.8H14.7Q16.5 13.8 16.5 15.6' }],
])
export const emergencyShelter = createOutlineIcon('IconEmergencyShelter', [
  building,
  ['path', { d: 'M12 11.1V16.5M9.3 13.8H14.7' }],
])

export const IconWindshelter = windshelter.Icon
export const IconWildernessHut = wildernessHut.Icon
export const IconWildernessHutPaid = wildernessHutPaid.Icon
export const IconMountainHut = mountainHut.Icon
export const IconMountainStation = mountainStation.Icon
export const IconEmergencyShelter = emergencyShelter.Icon

export const stageRoute = createOutlineIcon('IconStageRoute', [
  [
    'path',
    { d: 'M6 18a2 2 0 1 0 .01 0 M18 4a2 2 0 1 0 .01 0 M8 18h4a3 3 0 0 0 0-6h-1a3 3 0 0 1 0-6h5' },
  ],
])
