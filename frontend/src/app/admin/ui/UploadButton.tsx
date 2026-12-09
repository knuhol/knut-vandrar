import { useId, type ReactNode, type Ref } from 'react'
import { Button, Stack, type ButtonProps } from '@mui/material'
import { FieldHelp } from './FieldHelp'

export function UploadButton({
  label,
  inputLabel = label,
  inputRef,
  variant,
  accept,
  disabled,
  multiple = false,
  required = false,
  help,
  error,
  field,
  children,
  onFiles,
}: {
  label: string
  inputLabel?: string
  inputRef?: Ref<HTMLInputElement>
  variant?: ButtonProps['variant']
  accept: string
  disabled: boolean
  multiple?: boolean
  required?: boolean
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
        variant={error || required ? 'outlined' : variant}
        sx={{
          ...(required && {
            fontWeight: 500,
            '&:not(:hover):not([aria-invalid]):not(.Mui-disabled)': {
              boxShadow:
                'inset var(--admin-required-field-padding) 0 var(--admin-required-field-accent)',
              borderInlineStartColor: 'var(--admin-required-field-accent)',
            },
          }),
          '&:has(input:focus-visible)': {
            outline: 'var(--admin-focus-width) solid var(--admin-focus-color)',
            outlineOffset: 'var(--admin-focus-width)',
          },
        }}
      >
        {label}
        <input
          ref={inputRef}
          type="file"
          aria-label={inputLabel}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || help ? hint : undefined}
          style={{ position: 'absolute', width: 1, height: 1, clipPath: 'inset(50%)' }}
          accept={accept}
          multiple={multiple}
          required={required}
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
