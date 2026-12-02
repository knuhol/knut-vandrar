import { FormHelperText, type FormHelperTextProps } from '@mui/material'

export function FieldHelp(props: Omit<FormHelperTextProps, 'sx'>) {
  return <FormHelperText {...props} sx={{ m: 0, overflowWrap: 'anywhere' }} />
}
