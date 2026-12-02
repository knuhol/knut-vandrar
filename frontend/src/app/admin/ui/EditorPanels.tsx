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
import { EditorFieldGrid, EditorFieldStack, EditorFormGroup } from './EditorFieldRow'
import { formDimensions, pixels, type FormWidth } from './adminFormLayout'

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

const panelGap = 12
const desktopPanelPadding = 16
const panelPadding = { xs: '12px', lg: pixels(desktopPanelPadding) }
const panelBorders = 4

function formPanelWidth(width: Exclude<FormWidth, 'full'>) {
  return (
    formDimensions.label +
    formDimensions.gap +
    formDimensions.inputs[width] +
    2 * desktopPanelPadding +
    panelBorders
  )
}

export function Panels({
  children,
  columns = '1fr 1fr',
  minWidth = '48rem',
  formWidths,
}: {
  children: ReactNode
  minWidth?: string
  columns?: string
  formWidths?: readonly [FormWidth, FormWidth]
}) {
  const [left, right] = formWidths ?? []
  const preferred =
    left && right && left !== 'full' && right !== 'full'
      ? [formPanelWidth(left), formPanelWidth(right)]
      : undefined
  const pairWidth = preferred ? pixels(preferred[0] + preferred[1] + panelGap) : minWidth
  const tracks = preferred
    ? preferred.map((width) => `minmax(${pixels(width)}, 1fr)`).join(' ')
    : columns
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'panelPair', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          ['@container panelPair (min-width: ' + pairWidth + ')']: { gridTemplateColumns: tracks },
          gap: pixels(panelGap),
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
  const content = rows ? (
    <EditorFieldGrid width={formWidth}>{children}</EditorFieldGrid>
  ) : formWidth ? (
    <EditorFormGroup width={formWidth}>{children}</EditorFormGroup>
  ) : (
    children
  )
  return (
    <Paper
      component={title ? 'section' : 'div'}
      aria-label={title}
      variant="outlined"
      sx={{
        p: panelPadding,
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
      <EditorFieldStack fill>{content}</EditorFieldStack>
    </Paper>
  )
}

export function MasterDetail({
  children,
  detailWidth,
}: {
  children: ReactNode
  detailWidth?: Exclude<FormWidth, 'full'>
}) {
  const listWidth = 256
  const details = detailWidth ? formPanelWidth(detailWidth) : 448
  return (
    <Panels
      minWidth={pixels(Math.max(768, listWidth + details + panelGap))}
      columns={`minmax(${pixels(listWidth)}, 0.8fr) minmax(${pixels(details)}, 1.2fr)`}
    >
      {children}
    </Panels>
  )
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
