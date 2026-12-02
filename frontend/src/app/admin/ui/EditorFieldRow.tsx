import { Box } from '@mui/material'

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
      : 'var(--admin-detail-label-width, minmax(8rem, 34%)) minmax(0,1fr)'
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
