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
import {
  EditorFieldGrid,
  EditorFieldStack,
  EditorFormGroup,
  type FormWidth,
} from './EditorFieldRow'

import { UnsavedBadge } from './UnsavedBadge'
import type { Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { adminColor, unsavedSurface } from '@/admin/palette'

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
  accentHeading = false,
  rows = false,
  formWidth,
  inapplicable = false,
  dirty,
  children,
}: {
  title?: string
  dirty?: boolean
  rows?: boolean
  formWidth?: FormWidth
  inapplicable?: boolean
  icon?: LucideIcon
  entity?: Identity
  accentHeading?: boolean
  children: ReactNode
}) {
  const accent = entity ? adminColor('entity', entity) : 'var(--admin-neutral-accent)'
  const content = rows ? <EditorFieldGrid>{children}</EditorFieldGrid> : children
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
      }}
    >
      {title && (
        <Stack
          direction="row"
          gap={1}
          alignItems="center"
          sx={{ mb: 1.75, color: accentHeading && entity ? accent : 'text.secondary' }}
        >
          {Icon && <Icon size={19} aria-hidden />}
          <Typography component="h2" variant="subtitle1" fontWeight={600}>
            {title}
          </Typography>
          {dirty !== undefined && <UnsavedBadge reserved={!dirty} />}
        </Stack>
      )}
      <EditorFieldStack fill>
        {formWidth ? <EditorFormGroup width={formWidth}>{content}</EditorFormGroup> : content}
      </EditorFieldStack>
    </Paper>
  )
}

export function MasterDetail({ children }: { children: ReactNode }) {
  return <Panels columns="minmax(16rem, 0.8fr) minmax(28rem, 1.2fr)">{children}</Panels>
}

export function CollectionList({
  title,
  icon,
  entity,
  action,
  children,
}: {
  title: string
  icon: LucideIcon
  entity?: Identity
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <Panel title={title} icon={icon} entity={entity} accentHeading>
      {action}
      <Stack gap={0.5} sx={listingScrollSx}>
        {children}
      </Stack>
    </Panel>
  )
}

export function recordEntrySx(dirty: boolean, selected = false) {
  return {
    minWidth: 0,
    border: 1,
    borderRadius: 1,
    borderColor: dirty
      ? adminColor('persistence', 'unsaved')
      : selected
        ? 'primary.main'
        : 'divider',
  } as const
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
        ...recordEntrySx(dirty, selected),
        gap: 1.5,
        flexWrap: wrap ? 'wrap' : undefined,
        ...(thumbnail && { display: 'block', textAlign: 'left', p: 0.5 }),
        ...(dirty && { '&.Mui-selected, &.Mui-selected:hover': { bgcolor: unsavedSurface } }),
      }}
    />
  )
}
