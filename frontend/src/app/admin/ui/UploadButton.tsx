import { useId, type ReactNode } from 'react'
import { Button, Stack } from '@mui/material'
import { FieldHelp } from './FieldHelp'

export function UploadGroups({
  children,
  afterFields = false,
}: {
  children: ReactNode
  afterFields?: boolean
}) {
  // A field stack supplies its first spacing unit. Complete the upload group's
  // two-unit offset when it follows input fields.
  return (
    <Stack gap={2} sx={{ pt: afterFields ? 1 : undefined }}>
      {children}
    </Stack>
  )
}

export function UploadButton({
  label,
  inputLabel = label,
  accept,
  disabled,
  multiple = false,
  help,
  error,
  field,
  children,
  onFiles,
}: {
  label: string
  inputLabel?: string
  accept: string
  disabled: boolean
  multiple?: boolean
  help?: string
  error?: string
  field?: string
  children?: ReactNode
  onFiles: (files: File[]) => void
}) {
  const hint = useId()
  return (
    <Stack gap={1} alignItems="flex-start" minWidth={0} data-field={field}>
      <Button
        component="label"
        role={undefined}
        tabIndex={-1}
        disabled={disabled}
        data-admin-validation-action={error ? true : undefined}
        aria-invalid={Boolean(error) || undefined}
        variant={error ? 'outlined' : undefined}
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
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || help ? hint : undefined}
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
      {(error || help) && (
        <FieldHelp id={hint} error={Boolean(error)}>
          {error || help}
        </FieldHelp>
      )}
      {children}
    </Stack>
  )
}
