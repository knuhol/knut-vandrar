import { Box, Typography } from '@mui/material'
import { Fragment, type ReactNode } from 'react'

const detailColumns = 'var(--admin-detail-label-width, minmax(8rem, 34%)) minmax(0,1fr)'

export function EditorReadOnlyFields({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'readOnlyFields', minWidth: 0 }}>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gap: 0.5,
          alignItems: 'baseline',
          '@container readOnlyFields (min-width: 22rem)': {
            gridTemplateColumns: detailColumns,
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

const standaloneLabel = {
  '& .MuiInputLabel-root': {
    position: 'static',
    transform: 'none',
    maxWidth: 'none',
    whiteSpace: 'normal',
    overflow: 'visible',
    pointerEvents: 'auto',
    fontSize: 'inherit',
  },
  '& .MuiInputBase-root': { minWidth: 0 },
  '& .MuiOutlinedInput-notchedOutline legend': { width: 0 },
} as const

export function EditorFieldGrid({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ containerType: 'inline-size', containerName: 'fieldGrid' }}>
      <Box
        sx={{
          ...standaloneLabel,
          display: 'grid',
          rowGap: 2,
          columnGap: 1.5,
          '& > .MuiTextField-root': {
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            alignItems: 'center',
            rowGap: 0.5,
            minWidth: 0,
          },
          '& .MuiInputLabel-root': {
            ...standaloneLabel['& .MuiInputLabel-root'],
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
          '& .MuiFormHelperText-root': { mx: 0 },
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
  standalone = false,
  labelAdornment,
}: {
  children: React.ReactNode
  standalone?: boolean
  stacked?: boolean
  compact?: boolean
  labelAdornment?: React.ReactNode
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
        '& .MuiTextField-root': { width: '100%', minWidth: 0 },
        '& input': { minWidth: 0 },
        ...((compact || stacked || standalone) && standaloneLabel),
        ...(labelAdornment && {
          position: 'relative',
          '& .MuiInputLabel-root': { ...standaloneLabel['& .MuiInputLabel-root'], pl: 3 },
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
          ...standaloneLabel,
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
          '& .MuiFormHelperText-root': { gridColumn: stacked ? 1 : 2, mx: 0 },
        },
      }}
    >
      {labelAdornment && <Box data-field-label-adornment>{labelAdornment}</Box>}
      {children}
    </Box>
  )
}
