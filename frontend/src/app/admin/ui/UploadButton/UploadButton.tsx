import { useId, type ReactNode, type Ref } from 'react'
import { Button, Stack, type ButtonProps } from '@mui/material'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './UploadButton.module.scss'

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
    <Stack data-field={field} className={styles.field}>
      <Button
        component="label"
        role={undefined}
        tabIndex={-1}
        disabled={disabled}
        data-admin-validation-action={error ? true : undefined}
        aria-invalid={Boolean(error) || undefined}
        variant={error || required ? 'outlined' : variant}
        className={styles.button}
        data-required={required || undefined}
      >
        {label}
        <input
          ref={inputRef}
          type="file"
          aria-label={inputLabel}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || help ? hint : undefined}
          className={styles.file}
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
