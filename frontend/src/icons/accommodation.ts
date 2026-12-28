import { IconBed, IconHelp, IconTent } from '@tabler/icons-react'
import type { TablerIcon } from '@tabler/icons-react'
import { accommodationShapes } from './outlineAssets.generated'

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

export const accommodationIcons = {
  tent: { Icon: IconTent, shapes: accommodationShapes.tent },
  shelter: windshelter,
  wildernessHut,
  rentalWildernessHut: wildernessHutPaid,
  mountainHut,
  paidAccommodation: { Icon: IconBed, shapes: accommodationShapes.bed },
  unknown: { Icon: IconHelp, shapes: accommodationShapes.help },
} satisfies Record<AccommodationType, AccommodationIcon>

export function accommodationAppearance(type: string) {
  const label = Object.hasOwn(accommodationIcons, type) ? (type as AccommodationType) : 'unknown'
  return { label, ...accommodationIcons[label] }
}
