import {
  Box,
  ListItemButton,
  type ListItemButtonProps,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { createContext, useContext, useId, type ReactNode } from 'react'
import { type TablerIcon } from '@tabler/icons-react'
import { FieldHelp } from './FieldHelp'
import { EditorFieldGrid, EditorFieldStack, EditorFormGroup } from './EditorFieldRow'
import {
  editorPanelChrome,
  editorPanelGap,
  editorPanels,
  formDimensions,
  minimumFormWidth,
  mobileEditorInset,
  pixels,
  type FormWidth,
} from './adminFormLayout'
import { recordEntrySx } from './listingPresentation'

import { UnsavedBadge } from './UnsavedBadge'
import { entityHeadingColor, entityTint, type Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { adminColor, adminRaisedSurface, unsavedSurface } from '@/admin/palette'

export const listingScrollSx = {
  flex: 1,
  minHeight: '12rem',
  contain: 'size',
  overflowY: 'auto',
  '& > *': { flexShrink: 0 },
  '@container panelPair (max-width:48rem)': { contain: 'none', maxHeight: '60dvh' },
} as const

const panelPadding = { xs: pixels(mobileEditorInset), lg: pixels(editorPanels.desktopPadding) }

function formPanelWidth(width: Exclude<FormWidth, 'full'>, minContentWidth = 0) {
  return (
    Math.max(minimumFormWidth(formDimensions.inputs[width]), minContentWidth) + editorPanelChrome
  )
}

export function PanelStack({ children }: { children: ReactNode }) {
  return (
    <Stack gap={editorPanelGap} sx={{ minWidth: 0 }}>
      {children}
    </Stack>
  )
}

const panelPairMinWidth = '48rem'
export const panelPairQuery = `@container panelPair (min-width: ${panelPairMinWidth})`

export function Panels({
  children,
  columns = 'minmax(0, 1fr) minmax(0, 1fr)',
  minWidth = panelPairMinWidth,
  formWidths,
  minContentWidths,
  weights = [1, 1],
  align = 'stretch',
}: {
  children: ReactNode
  minWidth?: string
  columns?: string
  formWidths?: readonly [FormWidth, FormWidth]
  align?: 'start' | 'stretch'
  minContentWidths?: readonly [number | undefined, number | undefined]
  weights?: readonly [number, number]
}) {
  const [left, right] = formWidths ?? []
  const preferred =
    left && right && left !== 'full' && right !== 'full'
      ? [formPanelWidth(left, minContentWidths?.[0]), formPanelWidth(right, minContentWidths?.[1])]
      : undefined
  const pairWidth = preferred ? pixels(preferred[0] + preferred[1] + editorPanels.gap) : minWidth
  const tracks = preferred
    ? preferred
        .map((width, index) => `minmax(${pixels(width)}, ${String(weights[index])}fr)`)
        .join(' ')
    : columns
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'panelPair', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          gap: editorPanelGap,
          alignItems: 'start',
          ['@container panelPair (min-width: ' + pairWidth + ')']: {
            gridTemplateColumns: tracks,
            alignItems: align,
          },
          '& > *': { minWidth: 0 },
        }}
      >
        {children}
      </Box>
    </Box>
  )
}

export const EditorEntity = createContext<Identity | undefined>(undefined)
const DirtyPanel = createContext(false)

export function Panel({
  title,
  headingBadge,
  headingAdornment,
  headingActions,
  icon: Icon,
  entity: panelEntity,
  rows = false,
  formWidth,
  inapplicable = false,
  disabled = inapplicable,
  inset = false,
  elevated = false,
  retainEntitySurface = false,
  fieldPath,
  unavailableReason,
  dirty,
  children,
}: {
  title?: string
  headingBadge?: ReactNode
  headingAdornment?: ReactNode
  headingActions?: ReactNode
  dirty?: boolean
  rows?: boolean
  formWidth?: FormWidth
  inapplicable?: boolean
  disabled?: boolean
  inset?: boolean
  elevated?: boolean
  retainEntitySurface?: boolean
  fieldPath?: string
  unavailableReason?: ReactNode
  icon?: TablerIcon
  entity?: Identity | null
  children: ReactNode
}) {
  const inherited = useContext(EditorEntity)
  const entity = panelEntity === undefined ? inherited : panelEntity
  const parentDirty = useContext(DirtyPanel)
  const accent = entity ? adminColor('entity', entity) : 'var(--admin-neutral-accent)'
  const content = rows ? (
    <EditorFieldGrid width={formWidth}>{children}</EditorFieldGrid>
  ) : formWidth ? (
    <EditorFormGroup width={formWidth}>{children}</EditorFormGroup>
  ) : (
    children
  )
  const surface = elevated
    ? adminRaisedSurface
    : inset && !dirty
      ? 'var(--mui-palette-background-default)'
      : entity && retainEntitySurface
        ? entityTint(entity)
        : dirty && !parentDirty
          ? unsavedSurface
          : parentDirty
            ? 'transparent'
            : entity
              ? entityTint(entity)
              : 'var(--mui-palette-background-paper)'
  const reason = disabled ? unavailableReason : undefined
  const reasonId = useId()
  const padding = inset || elevated ? 2 : panelPadding
  const hasExplanation = unavailableReason !== undefined
  const outlineWidth = elevated ? '0px' : '1px'
  const leadingWidth = inset || elevated ? outlineWidth : '3px'
  const semantics = {
    component: title ? ('section' as const) : ('div' as const),
    'aria-label': title,
    'aria-describedby': reason ? reasonId : undefined,
    'aria-disabled': disabled || undefined,
    'data-field': fieldPath,
  }
  const body = (
    <>
      {title && (
        <Stack
          data-editor-panel-heading
          direction="row"
          gap={1}
          flexWrap={headingBadge || headingActions ? 'wrap' : undefined}
          alignItems="center"
          sx={{
            mb: elevated ? 1.25 : 1.5,
            color: entity && !inset ? entityHeadingColor(entity) : 'text.primary',
          }}
        >
          {Icon && <Icon size={19} aria-hidden />}
          <Typography component="h2" variant="subtitle1" fontWeight={elevated ? 500 : 600}>
            {title}
          </Typography>
          {headingAdornment}
          {(headingBadge || dirty !== undefined) && (
            <Stack
              component="span"
              direction="row"
              useFlexGap
              flexWrap="wrap"
              alignItems="center"
              gap={1}
            >
              {headingBadge}
              {dirty !== undefined && <UnsavedBadge reserved={!dirty} />}
            </Stack>
          )}
          {headingActions && <Box sx={{ ml: 'auto' }}>{headingActions}</Box>}
        </Stack>
      )}
      <EditorEntity.Provider value={entity ?? undefined}>
        <DirtyPanel.Provider value={parentDirty || Boolean(dirty)}>
          <EditorFieldStack fill>{content}</EditorFieldStack>
        </DirtyPanel.Provider>
      </EditorEntity.Provider>
    </>
  )
  // The Paper spans the explanation row so the helper can sit over the dimmed surface.
  const panel = (
    <Paper
      {...(hasExplanation ? {} : semantics)}
      data-admin-disabled-panel={disabled || undefined}
      variant={elevated ? 'elevation' : 'outlined'}
      elevation={elevated ? 0 : undefined}
      sx={{
        p: reason ? 'var(--admin-panel-padding)' : padding,
        minWidth: 0,
        bgcolor: surface,
        ...((dirty || parentDirty) && {
          '& .MuiFormLabel-root.Mui-error, & .MuiFormHelperText-root.Mui-error': {
            color: `color-mix(in srgb, ${adminColor('validation', 'error')} 70%, white)`,
          },
        }),
        ...(reason
          ? { display: 'grid', gridArea: '1 / 1 / 4 / 2', gridTemplateRows: 'subgrid' }
          : { display: 'flex', flexDirection: 'column' }),
        '--admin-required-field-accent': entity ? accent : 'var(--admin-default-field-accent)',
        borderInlineStart: inset || elevated ? undefined : `${leadingWidth} solid ${accent}`,
      }}
    >
      {hasExplanation ? (
        <Stack sx={reason ? { gridRow: 1, minWidth: 0 } : { display: 'contents' }}>{body}</Stack>
      ) : (
        body
      )}
    </Paper>
  )
  if (!hasExplanation) {
    return panel
  }
  return (
    <Box
      {...semantics}
      sx={(theme) => ({
        '--admin-panel-padding': typeof padding === 'number' ? theme.spacing(padding) : padding,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: reason ? 'auto auto minmax(0, 1fr)' : undefined,
        minWidth: 0,
      })}
    >
      {panel}
      {reason && (
        <Box
          sx={{
            gridArea: '2 / 1',
            minWidth: 0,
            pt: 1,
            pb: `calc(var(--admin-panel-padding) + ${outlineWidth})`,
            paddingInlineStart: `calc(var(--admin-panel-padding) + ${leadingWidth})`,
            paddingInlineEnd: `calc(var(--admin-panel-padding) + ${outlineWidth})`,
          }}
        >
          <FieldHelp id={reasonId}>{reason}</FieldHelp>
        </Box>
      )}
    </Box>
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
      minWidth={pixels(Math.max(768, listWidth + details + editorPanels.gap))}
      columns={`minmax(${pixels(listWidth)}, 0.8fr) minmax(${pixels(details)}, 1.2fr)`}
    >
      {children}
    </Panels>
  )
}

export function RecordList({ children }: { children: ReactNode }) {
  return <Stack sx={listingScrollSx}>{children}</Stack>
}

export function RecordIcon({ icon: Icon, entity }: { icon: TablerIcon; entity: Identity }) {
  return (
    <Box
      component={Icon}
      size={18}
      aria-hidden
      sx={{ color: adminColor('entity', entity), flexShrink: 0 }}
    />
  )
}

export function RecordText({
  primary,
  secondary,
  invalid,
}: {
  primary: ReactNode
  secondary?: ReactNode
  invalid?: boolean
}) {
  return (
    <Stack minWidth={0}>
      <Typography color={invalid ? 'error.light' : undefined}>{primary}</Typography>
      {secondary && (
        <Typography variant="body2" color="text.secondary">
          {secondary}
        </Typography>
      )}
    </Stack>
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
  icon: TablerIcon
  entity?: Identity
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <Panel title={title} icon={icon} entity={entity}>
      {action}
      <RecordList>{children}</RecordList>
    </Panel>
  )
}

export function RecordEntry({
  dirty = false,
  selected,
  thumbnail,
  emphasis,
  wrap,
  ...props
}: Omit<ListItemButtonProps, 'sx'> & {
  dirty?: boolean
  thumbnail?: boolean
  wrap?: boolean
  emphasis?: { outline: string; tint: string; selectedTint: string }
}) {
  const parentDirty = useContext(DirtyPanel)
  return (
    <ListItemButton
      {...props}
      selected={selected}
      aria-pressed={Boolean(selected)}
      aria-description={dirty ? messages.unsavedChanges : undefined}
      sx={{
        ...recordEntrySx(dirty, selected),
        gap: 1.5,
        flexGrow: 0,
        flexWrap: wrap ? 'wrap' : undefined,
        ...(thumbnail && { display: 'block', textAlign: 'left', p: 0.5 }),
        ...(emphasis && {
          borderColor: emphasis.outline,
          bgcolor: emphasis.tint,
          '&.Mui-selected, &.Mui-selected:hover': {
            backgroundImage: `linear-gradient(${emphasis.selectedTint}, ${emphasis.selectedTint})`,
          },
        }),
        ...(!emphasis &&
          dirty &&
          !parentDirty && { '&.Mui-selected, &.Mui-selected:hover': { bgcolor: unsavedSurface } }),
      }}
    />
  )
}
