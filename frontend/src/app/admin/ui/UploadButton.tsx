import { Button } from '@mui/material'

export function UploadButton({
  label,
  inputLabel = label,
  accept,
  disabled,
  multiple = false,
  onFiles,
}: {
  label: string
  inputLabel?: string
  accept: string
  disabled: boolean
  multiple?: boolean
  onFiles: (files: File[]) => void
}) {
  return (
    <Button component="label" role={undefined} tabIndex={-1} disabled={disabled}>
      {label}
      <input
        type="file"
        aria-label={inputLabel}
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
  )
}
