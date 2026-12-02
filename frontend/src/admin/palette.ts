import { amber, blue, green, orange, red } from '@mui/material/colors'

const mapShareRed = '#C94F3D'

// createTheme emits these as CSS variables on the admin root, including portal content.
export const adminColors = {
  entity: {
    photo: '#80DEEA',
    achievement: '#F48FB1',
    hike: '#64B5F6',
    trail: '#4DB6AC',
    hikingArea: '#81C784',
    region: '#B0BEC5',
    trackCollection: '#FFB74D',
    page: '#CE93D8',
    garmin: mapShareRed,
  },
  lifecycle: { planned: '#64B5F6', ongoing: '#FFB74D', completed: '#81C784', aborted: '#EF5350' },
  publication: {
    draft: 'var(--mui-palette-text-secondary)',
    published: 'var(--mui-palette-common-white)',
  },
  provenance: { planning: '#FFB74D', recorded: '#64B5F6', mapshare: mapShareRed },
  readiness: {
    ready: green[300],
    incomplete: orange[400],
    missing: amber[500],
    optional: 'var(--mui-palette-text-secondary)',
    unavailable: 'var(--mui-palette-text-disabled)',
    inapplicable: 'var(--mui-palette-text-disabled)',
  },
  validation: { error: red[400] },
  persistence: {
    unpersisted: 'var(--mui-palette-text-secondary)',
    saved: green[300],
    unsaved: amber[500],
    saving: blue[200],
    failed: red[400],
  },
} as const

declare module '@mui/material/styles' {
  interface ThemeOptions {
    admin?: typeof adminColors
  }
}

export function adminColor<Family extends keyof typeof adminColors>(
  family: Family,
  role: keyof (typeof adminColors)[Family] & string,
) {
  return `var(--mui-admin-${family}-${role})`
}

export function fieldLabelColorSx(color: string) {
  return {
    '& .MuiInputLabel-root:not(.Mui-disabled, .Mui-error)': {
      color,
    },
  }
}

export function sourceLabelSx(source: keyof typeof adminColors.provenance) {
  const color = adminColor('provenance', source)
  return fieldLabelColorSx(
    source === 'mapshare' ? `color-mix(in srgb, ${color} 70%, white)` : color,
  )
}

export function readinessChipSx(role: keyof typeof adminColors.readiness, outlined = true) {
  const color = adminColor('readiness', role)
  return outlined
    ? { color, borderColor: 'currentColor' }
    : { bgcolor: color, color: 'common.black' }
}

export const unsavedSurface = `color-mix(in srgb, ${adminColor('persistence', 'unsaved')} 14%, transparent)`

export function nestedRecordSx(dirty: boolean) {
  return { p: 2, bgcolor: dirty ? unsavedSurface : undefined }
}

export function persistenceFeedbackSx(state: 'saved' | 'failed') {
  const color = adminColor('persistence', state)
  return {
    color: `color-mix(in srgb, ${color} 40%, white)`,
    bgcolor: `color-mix(in srgb, ${color} 12%, var(--mui-palette-background-paper))`,
    '& .MuiAlert-icon': { color },
  }
}
