import { Box, Stack, Typography } from '@mui/material'
import { Fragment, type ReactNode } from 'react'

const detailColumns = 'var(--admin-detail-label-width, minmax(8rem, 34%)) minmax(0,1fr)'

export function EditorReadOnlyFields({
  rows,
  compact = false,
}: {
  rows: { label: string; value: ReactNode }[]
  compact?: boolean
}) {
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'readOnlyFields', minWidth: 0 }}>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gap: 0.5,
          alignItems: 'baseline',
          [compact
            ? '@container readOnlyFields (min-width: 12rem)'
            : '@container readOnlyFields (min-width: 22rem)']: {
            gridTemplateColumns: compact
              ? 'var(--admin-field-label-width, 5rem) minmax(0,1fr)'
              : detailColumns,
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

const fieldGap = 1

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
    <Box sx={{ containerType: 'inline-size', containerName: 'fieldGrid' }}>
      <Box
        sx={{
          display: 'grid',
          rowGap: fieldGap,
          columnGap: 1.5,
          '& > .MuiTextField-root': {
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            alignItems: 'center',
            minWidth: 0,
          },
          '& .MuiInputLabel-root': {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
          '@container fieldGrid (min-width: 20rem)': {
            gridTemplateColumns: '11rem minmax(0, 1fr)',
            '& > .MuiTextField-root': {
              gridColumn: '1 / -1',
              gridTemplateColumns: 'subgrid',
            },
            '& .MuiFormHelperText-root': { gridColumn: 2 },
          },
        }}
      >
        {children}
      </Box>
    </Box>
  )
}

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  compact = false,
  stacked = false,
  labelAdornment,
  controlOnly = false,
}: {
  children: React.ReactNode
  stacked?: boolean
  compact?: boolean
  labelAdornment?: React.ReactNode
  controlOnly?: boolean
}) {
  const columns = stacked
    ? 'minmax(0,1fr)'
    : compact
      ? 'var(--admin-field-label-width, 5rem) minmax(0,1fr)'
      : detailColumns
  return (
    <Box
      sx={{
        minWidth: 0,
        containerType: 'inline-size',
        containerName: 'fieldRow',
        '& [data-field-control-only] > .MuiFormControlLabel-root': { m: 0 },
        ...(labelAdornment && {
          position: 'relative',
          '& .MuiInputLabel-root': { pl: 3 },
          '& > [data-field-label-adornment]': {
            position: 'absolute',
            insetInline: 0,
            top: 0,
            display: 'grid',
            alignItems: 'center',
            minHeight: '1.5em',
            pointerEvents: 'none',
            zIndex: 1,
            '& > *': { justifySelf: 'start', pointerEvents: 'auto' },
          },
        }),
        [stacked
          ? '@container fieldRow (min-width: 0px)'
          : compact
            ? '@container fieldRow (min-width: 12rem)'
            : '@container fieldRow (min-width: 22rem)']: {
          '& > [data-field-control-only]': {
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
          },
          ...(!stacked &&
            labelAdornment && {
              '& .MuiInputLabel-root': { pl: 0, pr: 3 },
              '& > [data-field-label-adornment]': {
                gridTemplateColumns: columns,
                minHeight: 40,
                '& > *': { justifySelf: 'end', pointerEvents: 'auto' },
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
      {labelAdornment && <Box data-field-label-adornment>{labelAdornment}</Box>}
      {controlOnly ? <Box data-field-control-only>{children}</Box> : children}
    </Box>
  )
}
