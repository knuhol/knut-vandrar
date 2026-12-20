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
import { FieldHelp } from '../FieldHelp/FieldHelp'
import {
  EditorFieldGrid,
  EditorFieldStack,
  EditorFormGroup,
} from '../EditorFieldRow/EditorFieldRow'
import {
  editorPanelChrome,
  editorPanels,
  formColumnGap,
  formDimensions,
  minimumFormWidth,
  pixels,
  type FormWidth,
} from '../adminFormLayout'

import { UnsavedBadge } from '../UnsavedBadge/UnsavedBadge'
import styles from './EditorPanels.module.scss'
import { entityHeadingColor, entityTint, type Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { adminColor, adminRaisedSurface, UNSAVED_SURFACE } from '@/admin/palette'

function formPanelWidth(width: Exclude<FormWidth, 'full'>, minContentWidth = 0) {
  return (
    Math.max(minimumFormWidth(formDimensions.inputs[width]), minContentWidth) + editorPanelChrome
  )
}

export function PanelStack({ children }: { children: ReactNode }) {
  return <Stack className={styles.stack}>{children}</Stack>
}

const PANEL_PAIR_MIN_WIDTH = '48rem'

export function Panels({
  children,
  columns = 'minmax(0, 1fr) minmax(0, 1fr)',
  minWidth = PANEL_PAIR_MIN_WIDTH,
  formWidths,
  minContentWidths,
  weights = [1, 1],
  align = 'stretch',
  fieldGroups = false,
}: {
  children: ReactNode
  minWidth?: string
  columns?: string
  formWidths?: readonly [FormWidth, FormWidth]
  align?: 'start' | 'stretch'
  fieldGroups?: boolean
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
    <Box className={styles.container}>
      <Box
        className={styles.grid}
        style={fieldGroups ? { '--admin-panel-column-gap': formColumnGap } : undefined}
        sx={{
          ['@container (min-width: ' + pairWidth + ')']: {
            '--admin-panel-columns': tracks,
            '--admin-panel-alignment': align,
          },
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

  let surface
  if (elevated) {
    surface = adminRaisedSurface
  } else if (inset && !dirty) {
    surface = 'var(--mui-palette-background-default)'
  } else if (entity && retainEntitySurface) {
    surface = entityTint(entity)
  } else if (dirty && !parentDirty) {
    surface = UNSAVED_SURFACE
  } else if (parentDirty) {
    surface = 'transparent'
  } else if (entity) {
    surface = entityTint(entity)
  } else {
    surface = 'var(--mui-palette-background-paper)'
  }

  const reason = disabled ? unavailableReason : undefined
  const reasonId = useId()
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
          className={styles.heading}
          data-wrap={headingBadge || headingActions ? true : undefined}
        >
          {Icon && <Icon size={19} aria-hidden />}
          <Typography
            component="h2"
            variant="subtitle1"
            data-elevated={elevated || undefined}
            className={styles.title}
          >
            {title}
          </Typography>
          {headingAdornment}
          {(headingBadge || dirty !== undefined) && (
            <Stack component="span" direction="row" useFlexGap className={styles.badges}>
              {headingBadge}
              {dirty !== undefined && <UnsavedBadge reserved={!dirty} />}
            </Stack>
          )}
          {headingActions && <Box className={styles.actions}>{headingActions}</Box>}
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
      className={styles.panel}
      data-padded={inset || elevated || undefined}
      data-explained={Boolean(reason) || undefined}
      data-dirty={dirty || parentDirty || undefined}
      style={{
        '--admin-panel-surface': surface,
        '--admin-panel-accent': accent,
        '--admin-required-field-accent': entity ? accent : 'var(--admin-default-field-accent)',
        '--admin-panel-heading':
          entity && !inset ? entityHeadingColor(entity) : 'var(--mui-palette-text-primary)',
      }}
    >
      {hasExplanation ? (
        <Stack className={styles.body} data-reason={Boolean(reason) || undefined}>
          {body}
        </Stack>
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
      className={styles.explanation}
      data-padded={inset || elevated || undefined}
      data-explained={Boolean(reason) || undefined}
      style={{ '--admin-panel-outline': outlineWidth, '--admin-panel-leading': leadingWidth }}
    >
      {panel}
      {reason && (
        <Box className={styles.reason}>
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
  return <Stack className={styles.list}>{children}</Stack>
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
    <Stack className={styles.text}>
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

  let selectionOutline
  if (dirty) {
    selectionOutline = adminColor('persistence', 'unsaved')
  } else if (selected) {
    selectionOutline = 'var(--mui-palette-primary-main)'
  }

  return (
    <ListItemButton
      {...props}
      selected={selected}
      aria-pressed={Boolean(selected)}
      aria-description={dirty ? messages.unsavedChanges : undefined}
      className={[styles.entry, props.className].filter(Boolean).join(' ')}
      data-wrap={wrap || undefined}
      data-thumbnail={thumbnail || undefined}
      data-unsaved={(!emphasis && dirty && !parentDirty) || undefined}
      style={{
        ...props.style,
        '--admin-entry-outline': emphasis?.outline ?? selectionOutline,
        '--admin-entry-tint': emphasis?.tint,
        '--admin-entry-selected-tint': emphasis?.selectedTint,
      }}
      data-emphasis={emphasis ? true : undefined}
    />
  )
}
