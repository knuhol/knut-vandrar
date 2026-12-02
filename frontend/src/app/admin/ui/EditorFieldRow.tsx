import { Box, Stack, Typography } from '@mui/material'
import { Children, Fragment, type ReactNode } from 'react'

const formWidths = { compact: '30rem', standard: '42rem', wide: '56rem', full: '100%' }
export type FormWidth = keyof typeof formWidths

const labelColumn = 'var(--admin-form-label, 11rem)'
const rowColumns = labelColumn + ' minmax(0, 1fr)'
const horizontal = '@container fieldRow (min-width: 24rem)'
const fieldGap = 1

export function EditorFormGroup({
  children,
  width = 'standard',
  labels = 'standard',
}: {
  children: ReactNode
  width?: FormWidth
  labels?: 'standard' | 'short'
}) {
  return (
    <Stack
      data-editor-form-group={width}
      gap={fieldGap}
      sx={{
        width: '100%',
        maxWidth: formWidths[width],
        minWidth: 0,
        '--admin-form-width': formWidths[width],
        '--admin-form-label': labels === 'short' ? '8rem' : '11rem',
      }}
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
      sx={{
        containerType: 'inline-size',
        containerName: 'readOnlyFields',
        minWidth: 0,
        maxWidth: 'var(--admin-form-width, ' + formWidths.standard + ')',
      }}
    >
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gap: compact ? 0.5 : fieldGap,
          alignItems: 'baseline',
          '@container readOnlyFields (min-width: 24rem)': {
            gridTemplateColumns: rowColumns,
            columnGap: 1.5,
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

export function EditorFieldGrid({ children }: { children: React.ReactNode }) {
  return (
    <EditorFormGroup>
      {Children.map(children, (control) => control && <EditorFieldRow>{control}</EditorFieldRow>)}
    </EditorFormGroup>
  )
}

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  stacked = false,
  labelAdornment,
  controlOnly = false,
}: {
  children: React.ReactNode
  stacked?: boolean
  labelAdornment?: React.ReactNode
  controlOnly?: boolean
}) {
  const columns = stacked ? 'minmax(0,1fr)' : rowColumns
  return (
    <Box
      sx={{
        minWidth: 0,
        width: '100%',
        maxWidth: stacked ? undefined : 'var(--admin-form-width, ' + formWidths.standard + ')',
        containerType: 'inline-size',
        containerName: 'fieldRow',
        '& [data-field-control-only] > .MuiFormControlLabel-root': { m: 0 },
        ...(labelAdornment && {
          position: 'relative',
          '& .MuiInputLabel-root': { pr: 3 },
          '& [data-field-label-adornment]': {
            position: 'absolute',
            insetInline: 0,
            top: 0,
            display: 'grid',
            alignItems: 'center',
            minHeight: '1.5em',
            pointerEvents: 'none',
            zIndex: 1,
            '& > *': { justifySelf: 'end', pointerEvents: 'auto' },
          },
        }),
        [stacked ? '@container fieldRow (min-width: 0px)' : horizontal]: {
          '& [data-field-control-only]': {
            display: 'grid',
            gridTemplateColumns: columns,
            columnGap: 1.5,
            '& > *': { gridColumn: stacked ? 1 : 2, justifySelf: 'start' },
          },
          '& .MuiTextField-root:has(> .MuiInputLabel-root)': {
            display: 'grid',
            gridTemplateColumns: columns,
            alignItems: 'center',
            columnGap: 1.5,
            '& > .MuiInputLabel-root': { gridColumn: 1, gridRow: 1 },
            '& > .MuiInputBase-root': { gridColumn: stacked ? 1 : 2 },
          },
          ...(!stacked &&
            labelAdornment && {
              '& .MuiInputLabel-root': { pl: 0, pr: 3 },
              '& [data-field-label-adornment]': {
                gridTemplateColumns: columns,
                minHeight: 'var(--admin-field-height)',
                '& > *': { gridColumn: 1, justifySelf: 'end', pointerEvents: 'auto' },
              },
            }),
          ...(!stacked && {
            '& .MuiTextField-root:has(textarea) > .MuiInputLabel-root': {
              alignSelf: 'start',
              pt: 1.25,
            },
          }),
          '& .MuiFormHelperText-root': { gridColumn: stacked ? 1 : 2 },
        },
      }}
    >
      <Box sx={{ position: 'relative', minWidth: 0 }}>
        {labelAdornment && <Box data-field-label-adornment>{labelAdornment}</Box>}
        {controlOnly ? <Box data-field-control-only>{children}</Box> : children}
      </Box>
    </Box>
  )
}
