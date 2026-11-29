import { IconBed, IconHelp, IconTent } from '@tabler/icons-react'
import type { TablerIcon } from '@tabler/icons-react'
import { __iconNode as bedShapes } from '@tabler/icons-react/dist/esm/icons/IconBed.mjs'
import { __iconNode as helpShapes } from '@tabler/icons-react/dist/esm/icons/IconHelp.mjs'
import { __iconNode as tentShapes } from '@tabler/icons-react/dist/esm/icons/IconTent.mjs'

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
  tent: { Icon: IconTent, shapes: tentShapes },
  shelter: windshelter,
  wildernessHut,
  rentalWildernessHut: wildernessHutPaid,
  mountainHut,
  paidAccommodation: { Icon: IconBed, shapes: bedShapes },
  unknown: { Icon: IconHelp, shapes: helpShapes },
} satisfies Record<AccommodationType, AccommodationIcon>

export function accommodationAppearance(type: string) {
  const label = Object.hasOwn(accommodationIcons, type) ? (type as AccommodationType) : 'unknown'
  return { label, ...accommodationIcons[label] }
}
