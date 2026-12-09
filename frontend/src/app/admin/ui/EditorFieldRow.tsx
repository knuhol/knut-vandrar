import { Box, Stack, Typography } from '@mui/material'
import { Children, Fragment, isValidElement, type ReactNode } from 'react'

import {
  editorFieldGap,
  fieldIndicatorGap,
  fieldIndicatorSize,
  fieldLayoutQueries,
  formColumnGap,
  formDimensions,
  formInputWidth,
  formLabelWidth,
  minimumFormWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from './adminFormLayout'

export const sharedInputWidth = `var(--admin-form-input, ${formInputWidth('standard')})`
const indicatorWidth = pixels(fieldIndicatorSize)
const indicatorGap = pixels(fieldIndicatorGap)
const indicatorSlot = pixels(fieldIndicatorSize + fieldIndicatorGap)
const stackedColumns = 'minmax(0, 1fr)'
const cappedColumns = `minmax(0, min(100%, ${sharedInputWidth})) minmax(0, 1fr)`
const inputOffset = `calc(${formLabelWidth} + ${formColumnGap})`
const horizontalColumns = `${formLabelWidth} ${formColumnGap} minmax(0, min(var(--admin-control-width), calc(100% - ${inputOffset}))) minmax(0, 1fr)`
const stackedLayout = {
  '--admin-field-columns': stackedColumns,
  '--admin-field-input-column': '1',
  '--admin-field-input-offset': '0px',
  '--admin-indicated-columns': `${indicatorWidth} ${indicatorGap} minmax(0, 1fr)`,
  '--admin-indicated-label-column': '1 / -1',
  '--admin-indicated-label-padding': '0px',
  '--admin-indicated-input-column': '3',
  '--admin-indicator-column': '1',
  '--admin-indicator-align': 'stretch',
  '--admin-indicated-field-gap': 'var(--admin-field-helper-gap)',
  '--admin-field-label-inset': '0px',
  '--admin-field-label-row': '1',
  '--admin-field-control-row': '2',
  '--admin-field-helper-row': '3',
  '--admin-field-select-height': 'auto',
  '--admin-field-select-wrap': 'normal',
  '--admin-control-width': sharedInputWidth,
}

function rowLayout(minimum: number) {
  const horizontal = `@container fieldRow (min-width: ${pixels(minimumFormWidth(minimum))})`
  const labelTracks = fieldLayoutQueries('fieldRow')
  return {
    ...stackedLayout,
    ...labelTracks,
    [horizontal]: {
      ...labelTracks[horizontal],
      '--admin-field-columns': horizontalColumns,
      '--admin-field-input-column': '3',
      '--admin-field-input-offset': inputOffset,
      '--admin-indicated-columns': `minmax(0, calc(${inputOffset} - ${indicatorSlot})) ${indicatorWidth} ${indicatorGap} minmax(0, min(var(--admin-control-width), calc(100% - ${inputOffset}))) minmax(0, 1fr)`,
      '--admin-indicated-label-column': '1',
      '--admin-indicated-label-padding': indicatorGap,
      '--admin-indicated-input-column': '4',
      '--admin-indicator-column': '2',
      '--admin-indicator-align': 'start',
      '--admin-indicated-field-gap': '0px',
      '--admin-field-label-inset': 'max(0px, calc((var(--admin-field-height) - 1lh) / 2))',
      '--admin-field-label-row': '1 / 3',
      '--admin-field-control-row': '1',
      '--admin-field-helper-row': '2',
      '--admin-field-select-height': '1lh',
      '--admin-field-select-wrap': 'nowrap',
    },
  }
}

const horizontalLayout = rowLayout(usableInputWidth.ordinary)
const selectionLayout = rowLayout(usableInputWidth.selection)
const dateTimeLayout = {
  ...rowLayout(usableInputWidth.dateTime),
  '--admin-control-width': `max(${sharedInputWidth}, ${pixels(usableInputWidth.dateTime)})`,
}
const ratingLayout = rowLayout(usableInputWidth.rating)

export function EditorFormGroup({
  children,
  width = 'standard',
}: {
  children: ReactNode
  width?: FormWidth
}) {
  return (
    <Stack
      data-editor-form-group={width}
      gap={editorFieldGap}
      sx={{ minWidth: 0, '--admin-form-input': formInputWidth(width) }}
    >
      {children}
    </Stack>
  )
}

export function EditorReadOnlyFields({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <Box sx={{ container: 'fieldRow / inline-size', minWidth: 0 }}>
      <Stack
        component="dl"
        data-editor-read-only
        gap={editorFieldGap}
        sx={{
          m: 0,
          '--admin-read-only-row-height': 'var(--admin-field-height)',
          ...horizontalLayout,
        }}
      >
        {rows.map(({ label, value }) => (
          <Box
            key={label}
            sx={{
              display: 'grid',
              gridTemplateColumns: 'var(--admin-field-columns)',
              gap: 0.5,
              columnGap: 0,
              alignItems: 'center',
              minHeight: 'var(--admin-read-only-row-height)',
            }}
          >
            <Typography component="dt" color="text.secondary">
              {label}
            </Typography>
            <Typography
              component="dd"
              sx={{
                gridColumn: 'var(--admin-field-input-column)',
                m: 0,
                minWidth: 0,
                overflowWrap: 'anywhere',
              }}
            >
              {value}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Box>
  )
}

export function EditorFieldStack({
  children,
  fill = false,
}: {
  children: ReactNode
  fill?: boolean
}) {
  return (
    <Stack
      gap={editorFieldGap}
      flex={fill ? 1 : undefined}
      minWidth={0}
      sx={{
        '& > [data-editor-section-footer]': {
          mt: (theme) => `calc(-1 * ${theme.spacing(editorFieldGap)})`,
        },
      }}
    >
      {children}
    </Stack>
  )
}

export function EditorFieldGrid({ children, width }: { children: ReactNode; width?: FormWidth }) {
  function rows(controls: ReactNode): ReactNode {
    return Children.map(controls, (control) => {
      if (isValidElement<{ children: ReactNode }>(control) && control.type === Fragment) {
        return <Fragment>{rows(control.props.children)}</Fragment>
      }
      return control == null ? null : <EditorFieldRow>{control}</EditorFieldRow>
    })
  }
  return <EditorFormGroup width={width}>{rows(children)}</EditorFormGroup>
}

export function FieldIndicator({ children }: { children: ReactNode }) {
  return (
    <Box
      data-editor-field-indicator
      sx={{
        display: 'flex',
        alignItems: 'center',
        width: indicatorWidth,
        minHeight: 'var(--admin-field-height)',
      }}
    >
      {children}
    </Box>
  )
}

/** An indicator and the input own separate grid tracks, including when a label wraps. */
const indicatedField = {
  display: 'grid',
  gridTemplateColumns: 'var(--admin-indicated-columns)',
  alignItems: 'start',
  '& > [data-editor-field-indicator]': {
    alignSelf: 'var(--admin-indicator-align)',
    gridColumn: 'var(--admin-indicator-column)',
    gridRow: 'var(--admin-field-control-row)',
    mt: 'var(--admin-indicated-field-gap)',
  },
  '& .MuiTextField-root:has(> .MuiInputLabel-root)': {
    display: 'contents',
    '& > .MuiInputLabel-root': {
      gridColumn: 'var(--admin-indicated-label-column)',
      gridRow: 1,
      paddingInlineEnd: 'var(--admin-indicated-label-padding)',
    },
    '& > .MuiInputBase-root': {
      gridColumn: 'var(--admin-indicated-input-column)',
      mt: 'var(--admin-indicated-field-gap)',
    },
    '& > .MuiFormHelperText-root': {
      gridColumn: 'var(--admin-indicated-input-column) / -1',
      mt: 'var(--admin-field-helper-gap)',
    },
  },
} as const

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  field,
  stacked = false,
  editorial = false,
  labelHidden = false,
  labelAdornment,
  controlOnly = false,
  controlWidth,
}: {
  children: ReactNode
  field?: string
  stacked?: boolean
  editorial?: boolean
  labelHidden?: boolean
  labelAdornment?: ReactNode
  controlOnly?: boolean
  controlWidth?: Exclude<FormWidth, 'full'>
}) {
  const vertical = stacked || editorial || labelHidden
  return (
    <Box
      data-editor-field-row
      data-field={field}
      sx={{
        minWidth: 0,
        width: '100%',
        ...(editorial && { '--admin-form-input': formInputWidth('full') }),
        ...(controlWidth && { '--admin-form-input': formInputWidth(controlWidth) }),
        container: 'fieldRow / inline-size',
        '& :is(.MuiTextField-root:has(> .MuiInputLabel-root), [data-editor-control])': {
          display: 'grid',
          gridTemplateColumns: 'var(--admin-field-columns)',
          alignItems: 'start',
          '& > :is(.MuiInputLabel-root, [data-editor-label])': {
            gridColumn: 1,
            gridRow: 1,
            paddingBlockStart: 'var(--admin-field-label-inset)',
            ...(labelHidden && {
              position: 'absolute',
              width: 1,
              height: 1,
              clipPath: 'inset(50%)',
            }),
            overflowWrap: 'anywhere',
          },
          '& > :is(.MuiInputBase-root, [data-editor-input])': {
            gridColumn: 'var(--admin-field-input-column)',
            gridRow: 'var(--admin-field-control-row)',
            minWidth: 0,
            overflowWrap: 'anywhere',
          },
          '& > .MuiFormHelperText-root': {
            gridColumn: 'var(--admin-field-input-column) / -1',
            gridRow: 'var(--admin-field-helper-row)',
            minWidth: 0,
            overflowWrap: 'anywhere',
          },
          '&:has(> .MuiFormHelperText-root)': {
            gridTemplateRows: 'max-content auto',
            '& > :is(.MuiInputLabel-root, [data-editor-label])': {
              gridRow: 'var(--admin-field-label-row)',
            },
          },
          '& .MuiSelect-outlined:not(.MuiSelect-multiple)': {
            whiteSpace: 'var(--admin-field-select-wrap)',
            height: 'var(--admin-field-select-height)',
          },
        },
        '& [data-editor-field-actions]': { marginInlineStart: 'var(--admin-field-input-offset)' },
      }}
    >
      <Box
        sx={{
          minWidth: 0,
          ...(labelAdornment && {
            '& > [data-editor-field-indicator]:empty': { display: 'none' },
            '&:has(> [data-editor-field-indicator]:not(:empty))': indicatedField,
          }),
          ...(vertical
            ? {
                ...stackedLayout,
                ...(labelHidden && {
                  '--admin-field-columns': cappedColumns,
                  '--admin-field-control-row': '1',
                  '--admin-field-helper-row': '2',
                }),
                ...(stacked &&
                  !editorial && {
                    [`@container fieldRow (min-width: ${pixels(minimumFormWidth(usableInputWidth.ordinary))})`]:
                      {
                        '--admin-field-columns': cappedColumns,
                      },
                  }),
              }
            : {
                ...horizontalLayout,
                '&:has([role="combobox"])': controlWidth
                  ? rowLayout(
                      Math.max(usableInputWidth.selection, formDimensions.inputs[controlWidth]),
                    )
                  : selectionLayout,
                '&:has(input[type="datetime-local"])': dateTimeLayout,
                '&:has([data-editor-rating])': ratingLayout,
              }),
        }}
      >
        {labelAdornment && <FieldIndicator>{labelAdornment}</FieldIndicator>}
        {controlOnly ? (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'var(--admin-field-columns)',
              '& > *': { gridColumn: 'var(--admin-field-input-column)', justifySelf: 'start' },
              '& > .MuiFormControlLabel-root': { m: 0 },
            }}
          >
            {children}
          </Box>
        ) : (
          children
        )}
      </Box>
    </Box>
  )
}
