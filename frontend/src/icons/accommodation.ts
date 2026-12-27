import { IconBed, IconHelp, IconTent } from '@tabler/icons-react'
import type { TablerIcon } from '@tabler/icons-react'
import {
  __iconNode as bedShapes,
  __iconNode as helpShapes,
  __iconNode as tentShapes,
} from '@tabler/icons-react/dist/esm/icons/IconBed.mjs'

import {
  mountainHut,
  wildernessHut,
  wildernessHutPaid,
  windshelter,
  type OutlineShape,
} from './OutdoorIcons'
import type { AccommodationType } from '@/hiking/details'

export type AccommodationIcon = {
  Icon: TablerIcon
  shapes: readonly OutlineShape[]
}

// The icon registry generator verifies that Tabler outlines contain paths only.
function paths(nodes: typeof bedShapes): OutlineShape[] {
  return nodes.map(([, { d }]) => ['path', { d }])
}

export const accommodationIcons = {
  tent: { Icon: IconTent, shapes: paths(tentShapes) },
  shelter: windshelter,
  wildernessHut,
  rentalWildernessHut: wildernessHutPaid,
  mountainHut,
  paidAccommodation: { Icon: IconBed, shapes: paths(bedShapes) },
  unknown: { Icon: IconHelp, shapes: paths(helpShapes) },
} satisfies Record<AccommodationType, AccommodationIcon>

export function accommodationAppearance(type: string) {
  const label = Object.hasOwn(accommodationIcons, type) ? (type as AccommodationType) : 'unknown'
  return { label, ...accommodationIcons[label] }
}
