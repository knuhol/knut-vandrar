import {
  Box,
  ListItemButton,
  type ListItemButtonProps,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { EditorFieldRow } from './EditorFieldRow'

import { UnsavedBadge } from './UnsavedBadge'
import type { Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { adminColor, unsavedSurface } from '@/admin/palette'

export const editorSectionDensitySx = {
  '& .MuiAccordionSummary-root, & .MuiAccordionSummary-root.Mui-expanded': { minHeight: 48 },
  '& .MuiAccordionSummary-content, & .MuiAccordionSummary-content.Mui-expanded': { my: 1.5 },
  '& .MuiStack-root:has(> [data-admin-section])': { gap: 1 },
  '& .MuiStack-root:has(> [data-admin-section]) > *': { margin: '0 !important' },
} as const

const editorInputSurfaceSx = {
  '& .MuiOutlinedInput-root': {
    bgcolor: 'color-mix(in srgb,var(--mui-palette-background-default) 62%,transparent)',
  },
} as const

export const listingScrollSx = {
  flex: 1,
  minHeight: '12rem',
  contain: 'size',
  overflowY: 'auto',
  '& > *': { flexShrink: 0 },
  '@container panelPair (max-width:48rem)': { contain: 'none', maxHeight: '60dvh' },
} as const

export function Panels({
  children,
  columns = '1fr 1fr',
  minWidth = '48rem',
}: {
  children: ReactNode
  minWidth?: string
  columns?: string
}) {
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'panelPair', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          ['@container panelPair (min-width: ' + minWidth + ')']: { gridTemplateColumns: columns },
          gap: 1.5,
          '& > *': { minWidth: 0 },
        }}
      >
        {children}
      </Box>
    </Box>
  )
}

export function Panel({
  title,
  icon: Icon,
  entity,
  rows = false,
  inapplicable = false,
  dirty,
  children,
}: {
  title?: string
  dirty?: boolean
  rows?: boolean
  inapplicable?: boolean
  icon?: LucideIcon
  entity?: Identity
  children: ReactNode
}) {
  const accent = entity ? adminColor('entity', entity) : 'var(--admin-neutral-accent)'
  return (
    <Paper
      component={title ? 'section' : 'div'}
      aria-label={title}
      variant="outlined"
      sx={{
        p: { xs: 1.5, lg: 2 },
        minWidth: 0,
        bgcolor: dirty
          ? unsavedSurface
          : `color-mix(in srgb, ${accent} ${inapplicable ? '7%' : '16%'}, var(--mui-palette-background-paper))`,
        '& .MuiListItemButton-root': { flexGrow: 0, borderRadius: 1, px: 1.5, py: 1 },
        display: 'flex',
        flexDirection: 'column',
        borderInlineStart: `3px solid ${accent}`,
        ...editorInputSurfaceSx,
      }}
    >
      {title && (
        <Stack
          direction="row"
          gap={1}
          alignItems="center"
          sx={{ mb: 1.75, color: 'text.secondary' }}
        >
          {Icon && <Icon size={19} aria-hidden />}
          <Typography component="h2" variant="subtitle1" fontWeight={600}>
            {title}
          </Typography>
          {dirty !== undefined && <UnsavedBadge reserved={!dirty} />}
        </Stack>
      )}
      <Stack gap={1} flex={1}>
        {rows ? (
          <EditorFieldRow standalone>
            <Stack gap={1}>{children}</Stack>
          </EditorFieldRow>
        ) : (
          children
        )}
      </Stack>
    </Paper>
  )
}

export function MasterDetail({ children }: { children: ReactNode }) {
  return <Panels columns="minmax(16rem, 0.8fr) minmax(28rem, 1.2fr)">{children}</Panels>
}

export function RecordEntry({
  dirty = false,
  selected,
  thumbnail,
  wrap,
  ...props
}: Omit<ListItemButtonProps, 'sx'> & { dirty?: boolean; thumbnail?: boolean; wrap?: boolean }) {
  return (
    <ListItemButton
      {...props}
      selected={selected}
      aria-pressed={Boolean(selected)}
      aria-description={dirty ? messages.unsavedChanges : undefined}
      sx={{
        minWidth: 0,
        gap: 1.5,
        flexWrap: wrap ? 'wrap' : undefined,
        ...(thumbnail && { display: 'block', textAlign: 'left', p: 0.5 }),
        border: 1,
        borderColor: dirty
          ? adminColor('persistence', 'unsaved')
          : selected
            ? 'primary.main'
            : 'divider',
        ...(dirty && { '&.Mui-selected, &.Mui-selected:hover': { bgcolor: unsavedSurface } }),
      }}
    />
  )
}
