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
}: {
  children: React.ReactNode
  standalone?: boolean
  stacked?: boolean
  compact?: boolean
}) {
  return (
    <Box
      sx={{
        minWidth: 0,
        containerType: 'inline-size',
        containerName: 'fieldRow',
        '& .MuiTextField-root': { width: '100%', minWidth: 0 },
        '& input': { minWidth: 0 },
        ...((compact || stacked || standalone) && standaloneLabel),
        [stacked
          ? '@container fieldRow (min-width: 0px)'
          : compact
            ? '@container fieldRow (min-width: 12rem)'
            : '@container fieldRow (min-width: 22rem)']: {
          ...standaloneLabel,
          '& .MuiTextField-root:has(> .MuiInputLabel-root)': {
            display: 'grid',
            gridTemplateColumns: stacked
              ? 'minmax(0,1fr)'
              : compact
                ? 'var(--admin-field-label-width, 5rem) minmax(0,1fr)'
                : 'var(--admin-detail-label-width, minmax(8rem, 34%)) minmax(0, 1fr)',
            alignItems: 'center',
            columnGap: 1.5,
          },
          '& .MuiFormHelperText-root': { gridColumn: stacked ? 1 : 2, mx: 0 },
        },
      }}
    >
      {children}
    </Box>
  )
}
