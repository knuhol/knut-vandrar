import { FormHelperText, type FormHelperTextProps } from '@mui/material'

export function FieldHelp({ disabled = false, ...props }: Omit<FormHelperTextProps, 'sx'>) {
  return <FormHelperText disabled={disabled} {...props} sx={{ m: 0 }} />
}
