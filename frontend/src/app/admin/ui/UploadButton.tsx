import { useId } from 'react'
import { Button, Stack, Typography } from '@mui/material'

export function UploadButton({
  label,
  inputLabel = label,
  accept,
  disabled,
  multiple = false,
  help,
  onFiles,
}: {
  label: string
  inputLabel?: string
  accept: string
  disabled: boolean
  multiple?: boolean
  help?: string
  onFiles: (files: File[]) => void
}) {
  const hint = useId()
  return (
    <Stack gap={0.75} alignItems="flex-start" minWidth={0}>
      <Button
        component="label"
        role={undefined}
        tabIndex={-1}
        disabled={disabled}
        sx={{
          '&:has(input:focus-visible)': {
            outline: 'var(--admin-focus-width) solid var(--admin-focus-color)',
            outlineOffset: 'var(--admin-focus-width)',
          },
        }}
      >
        {label}
        <input
          type="file"
          aria-label={inputLabel}
          aria-describedby={help ? hint : undefined}
          style={{ position: 'absolute', width: 1, height: 1, clipPath: 'inset(50%)' }}
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            if (files.length > 0) {
              onFiles(files)
            }
          }}
        />
      </Button>
      {help && (
        <Typography id={hint} variant="body2" color="text.secondary">
          {help}
        </Typography>
      )}
    </Stack>
  )
}
