import { Box, Stack, Typography } from '@mui/material'
import { Children, Fragment, type ReactNode } from 'react'

import {
  formColumnGap,
  formHorizontalMinimum,
  formInputWidth,
  formLabelWidth,
  pixels,
  type FormWidth,
} from './adminFormLayout'

const inputWidth = `var(--admin-form-input, ${formInputWidth('standard')})`
const rowWidth = `calc(${formLabelWidth} + ${formColumnGap} + ${inputWidth})`
const horizontal = `@container fieldRow (min-width: ${pixels(formHorizontalMinimum)})`
const stackedColumns = `minmax(0, min(100%, ${inputWidth}))`
const horizontalColumns = `${formLabelWidth} minmax(0, 1fr)`
const fieldGap = 1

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
      gap={fieldGap}
      sx={{ minWidth: 0, '--admin-form-input': formInputWidth(width) }}
    >
      {children}
    </Stack>
  )
}

export function EditorReadOnlyFields({
  rows,
  compact = false,
}: {
  rows: { label: string; value: ReactNode }[]
  compact?: boolean
}) {
  return (
    <Box
      sx={{ container: 'fieldRow / inline-size', width: '100%', maxWidth: rowWidth, minWidth: 0 }}
    >
      <Box
        component="dl"
        data-editor-read-only
        sx={{
          m: 0,
          display: 'grid',
          gridTemplateColumns: stackedColumns,
          rowGap: compact ? 0.5 : fieldGap,
          alignItems: 'baseline',
          [horizontal]: {
            gridTemplateColumns: horizontalColumns,
            columnGap: formColumnGap,
          },
        }}
      >
        {rows.map(({ label, value }) => (
          <Fragment key={label}>
            <Typography component="dt" color="text.secondary">
              {label}
            </Typography>
            <Typography component="dd" sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
              {value}
            </Typography>
          </Fragment>
        ))}
      </Box>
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
    <Stack gap={fieldGap} flex={fill ? 1 : undefined} minWidth={0}>
      {children}
    </Stack>
  )
}

export function EditorFieldGrid({ children, width }: { children: ReactNode; width?: FormWidth }) {
  return (
    <EditorFormGroup width={width}>
      {Children.map(children, (control) => control && <EditorFieldRow>{control}</EditorFieldRow>)}
    </EditorFormGroup>
  )
}

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  stacked = false,
  editorial = false,
  labelAdornment,
  controlOnly = false,
}: {
  children: ReactNode
  stacked?: boolean
  editorial?: boolean
  labelAdornment?: ReactNode
  controlOnly?: boolean
}) {
  const vertical = stacked || editorial
  return (
    <Box
      data-editor-field-row
      sx={{
        minWidth: 0,
        width: '100%',
        maxWidth: vertical ? inputWidth : rowWidth,
        ...(editorial && { '--admin-form-input': formInputWidth('full') }),
        container: 'fieldRow / inline-size',
        '& .MuiTextField-root:has(> .MuiInputLabel-root)': {
          display: 'grid',
          gridTemplateColumns: 'var(--admin-field-columns)',
          alignItems: 'center',
          columnGap: formColumnGap,
          '& > .MuiInputLabel-root': {
            gridColumn: 1,
            gridRow: 1,
            paddingInlineEnd: 'var(--admin-field-label-end-padding)',
            overflowWrap: 'anywhere',
          },
          '& > .MuiInputBase-root, & > .MuiFormHelperText-root': {
            gridColumn: 'var(--admin-field-input-column)',
            minWidth: 0,
            overflowWrap: 'anywhere',
          },
          '&:has(textarea) > .MuiInputLabel-root': {
            alignSelf: 'start',
            paddingBlockStart: 'var(--admin-field-multiline-label-top)',
          },
        },
      }}
    >
      <Box
        sx={{
          position: 'relative',
          minWidth: 0,
          '--admin-field-columns': stackedColumns,
          '--admin-field-input-column': '1',
          '--admin-field-label-end-padding': labelAdornment ? '24px' : '0px',
          '--admin-field-multiline-label-top': '0px',
          '--admin-field-label-height': '1.5em',
          ...(!vertical && {
            [horizontal]: {
              '--admin-field-columns': horizontalColumns,
              '--admin-field-input-column': '2',
              '--admin-field-multiline-label-top': '10px',
              '--admin-field-label-height': 'var(--admin-field-height)',
            },
          }),
        }}
      >
        {labelAdornment && (
          <Box
            sx={{
              position: 'absolute',
              insetInline: 0,
              top: 0,
              display: 'grid',
              gridTemplateColumns: 'var(--admin-field-columns)',
              columnGap: formColumnGap,
              alignItems: 'center',
              minHeight: 'var(--admin-field-label-height)',
              pointerEvents: 'none',
              zIndex: 1,
              '& > *': { gridColumn: 1, justifySelf: 'end', pointerEvents: 'auto' },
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
              columnGap: formColumnGap,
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
