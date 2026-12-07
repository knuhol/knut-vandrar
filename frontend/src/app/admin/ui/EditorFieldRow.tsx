import { Box, Stack, Typography } from '@mui/material'
import { Children, Fragment, isValidElement, type ReactNode } from 'react'

import {
  editorFieldGap,
  fieldIndicatorGap,
  fieldIndicatorSize,
  fieldLayoutQueries,
  formColumnGap,
  formInputWidth,
  formLabelWidth,
  minimumFormWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from './adminFormLayout'

export const sharedInputWidth = `var(--admin-form-input, ${formInputWidth('standard')})`
const stackedColumns = 'minmax(0, 1fr)'
const cappedColumns = `minmax(0, min(100%, ${sharedInputWidth})) minmax(0, 1fr)`
const inputOffset = `calc(${formLabelWidth} + ${formColumnGap})`
const horizontalColumns = `${formLabelWidth} ${formColumnGap} minmax(0, min(var(--admin-control-width), calc(100% - ${inputOffset}))) minmax(0, 1fr)`
const stackedLayout = {
  '--admin-field-columns': stackedColumns,
  '--admin-field-input-column': '1',
  '--admin-field-input-offset': '0px',
  '--admin-field-label-height': '1.5em',
  '--admin-wand-column': '1',
  '--admin-wand-inset': '0px',
  '--admin-wand-top': 'calc(1.5em + var(--admin-field-helper-gap))',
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
      '--admin-field-label-height': 'var(--admin-field-height)',
      '--admin-wand-column': '3',
      '--admin-wand-inset': `calc(-1 * (${pixels(fieldIndicatorSize)} + ${pixels(fieldIndicatorGap)}))`,
      '--admin-wand-top': '0px',
      '--admin-field-control-inset': '0px',
      '--admin-field-label-end-padding': `var(--admin-wand-label-clearance, 0px)`,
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

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  stacked = false,
  editorial = false,
  labelHidden = false,
  labelAdornment,
  controlOnly = false,
}: {
  children: ReactNode
  stacked?: boolean
  editorial?: boolean
  labelHidden?: boolean
  labelAdornment?: ReactNode
  controlOnly?: boolean
}) {
  const vertical = stacked || editorial || labelHidden
  return (
    <Box
      data-editor-field-row
      sx={{
        minWidth: 0,
        width: '100%',
        ...(editorial && { '--admin-form-input': formInputWidth('full') }),
        container: 'fieldRow / inline-size',
        '& :is(.MuiTextField-root:has(> .MuiInputLabel-root), [data-editor-control])': {
          display: 'grid',
          gridTemplateColumns: 'var(--admin-field-columns)',
          alignItems: 'start',
          '& > :is(.MuiInputLabel-root, [data-editor-label])': {
            gridColumn: 1,
            gridRow: 1,
            paddingInlineEnd: 'var(--admin-field-label-end-padding)',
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
            marginInlineStart: 'var(--admin-field-control-inset, 0px)',
            ...(labelAdornment && {
              maxWidth: 'calc(100% - var(--admin-field-control-inset, 0px))',
            }),
            minWidth: 0,
            overflowWrap: 'anywhere',
          },
          '& > .MuiFormHelperText-root': {
            gridColumn: 'var(--admin-field-input-column) / -1',
            gridRow: 'var(--admin-field-helper-row)',
            marginInlineStart: 'var(--admin-field-control-inset, 0px)',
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
          position: 'relative',
          isolation: labelAdornment ? 'isolate' : undefined,
          minWidth: 0,
          '--admin-field-control-inset': labelAdornment
            ? pixels(fieldIndicatorSize + fieldIndicatorGap)
            : '0px',
          '--admin-wand-label-clearance': labelAdornment ? pixels(fieldIndicatorSize) : '0px',
          '--admin-field-label-end-padding': '0px',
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
                '&:has([role="combobox"])': selectionLayout,
                '&:has(input[type="datetime-local"])': dateTimeLayout,
                '&:has([data-editor-rating])': ratingLayout,
              }),
        }}
      >
        {labelAdornment && (
          <Box
            sx={{
              position: 'absolute',
              insetInline: 0,
              top: 'var(--admin-wand-top)',
              display: 'grid',
              gridTemplateColumns: 'var(--admin-field-columns)',
              alignItems: 'center',
              minHeight: 'var(--admin-field-height)',
              pointerEvents: 'none',
              zIndex: 2,
              '& > *': {
                gridColumn: 'var(--admin-wand-column)',
                marginInlineStart: 'var(--admin-wand-inset)',
                justifySelf: 'start',
                pointerEvents: 'auto',
              },
            }}
          >
            {labelAdornment}
          </Box>
        )}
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
