import type { AccommodationType } from '@/hiking/details'

// Tabler outline icons shared by the accommodation tags and the map sprites.
export const accommodationIconPaths = {
  tent: 'M11 14l4 6h6l-9 -16l-9 16h6l4 -6',
  freeShelter:
    'M5 12l-2 0l9 -9l9 9l-2 0 M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7 M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6',
  paidShelter:
    'M19 10l-7 -7l-9 9h2v7a2 2 0 0 0 2 2h6 M9 21v-6a2 2 0 0 1 2 -2h2c.387 0 .748 .11 1.054 .3 M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5 M19 21v1m0 -8v1',
  mountainHut:
    'M3 21l18 0 M4 21v-11l2.5 -4.5l5.5 -2.5l5.5 2.5l2.5 4.5v11 M10 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M9 21v-5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v5',
  paidAccommodation:
    'M5 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M22 17v-3h-20 M2 8v9 M12 14h10v-2a3 3 0 0 0 -3 -3h-7v5',
} satisfies Record<AccommodationType, string>
