import { Box } from '@mui/material'

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  compact = false,
}: {
  children: React.ReactNode
  compact?: boolean
}) {
  return (
    <Box
      sx={{
        minWidth: 0,
        containerType: 'inline-size',
        containerName: 'fieldRow',
        '& .MuiTextField-root': { width: '100%' },
        [compact
          ? '@container fieldRow (min-width: 12rem)'
          : '@container fieldRow (min-width: 22rem)']: {
          '& .MuiTextField-root': {
            display: 'grid',
            gridTemplateColumns: compact
              ? 'minmax(4rem, 24%) minmax(0,1fr)'
              : 'minmax(8rem, 34%) minmax(0, 1fr)',
            alignItems: 'center',
            columnGap: 1.5,
          },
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
          '& .MuiFormHelperText-root': { gridColumn: 2, mx: 0 },
        },
      }}
    >
      {children}
    </Box>
  )
}
