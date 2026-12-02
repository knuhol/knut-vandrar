import { Box, Stack, Typography } from '@mui/material'
import { Children, type ReactNode } from 'react'

import {
  fieldLayoutQueries,
  firstLabelTrack,
  formColumnGap,
  formInputWidth,
  formLabelWidth,
  pixels,
  type FormWidth,
} from './adminFormLayout'

export const sharedInputWidth = `var(--admin-form-input, ${formInputWidth('standard')})`
const horizontal = `@container fieldRow (min-width: ${pixels(firstLabelTrack.minimum)})`
const stackedColumns = `minmax(0, min(100%, ${sharedInputWidth}))`
const horizontalColumns = `${formLabelWidth} minmax(0, min(${sharedInputWidth}, calc(100% - ${formLabelWidth} - ${formColumnGap})))`
const fieldGap = 1

const horizontalLayout = {
  ...fieldLayoutQueries('fieldRow'),
  [horizontal]: {
    ...fieldLayoutQueries('fieldRow')[horizontal],
    '--admin-field-columns': horizontalColumns,
    '--admin-field-input-column': '2',
    '--admin-field-label-height': 'var(--admin-field-height)',
    '--admin-field-label-inset': 'max(0px, calc((var(--admin-field-height) - 1lh) / 2))',
  },
}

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

export function EditorReadOnlyFields({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <Box sx={{ container: 'fieldRow / inline-size', minWidth: 0 }}>
      <Stack
        component="dl"
        data-editor-read-only
        gap={fieldGap}
        sx={{
          m: 0,
          '--admin-field-columns': stackedColumns,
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
              columnGap: formColumnGap,
              alignItems: 'center',
              minHeight: 'var(--admin-read-only-row-height)',
            }}
          >
            <Typography component="dt" color="text.secondary">
              {label}
            </Typography>
            <Typography component="dd" sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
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
        '& .MuiTextField-root:has(> .MuiInputLabel-root)': {
          display: 'grid',
          gridTemplateColumns: 'var(--admin-field-columns)',
          alignItems: 'start',
          columnGap: formColumnGap,
          '& > .MuiInputLabel-root': {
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
          '& > .MuiInputBase-root, & > .MuiFormHelperText-root': {
            gridColumn: 'var(--admin-field-input-column)',
            minWidth: 0,
            overflowWrap: 'anywhere',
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
          '--admin-field-label-inset': '0px',
          '--admin-field-label-height': '1.5em',
          ...(!vertical && horizontalLayout),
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
