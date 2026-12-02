import { createContext, useContext, useState } from 'react'
import { TextField, type TextFieldProps } from '@mui/material'

export const HikeDraftEditing = createContext(false)

// Keep the active browser editing buffer when a draft acknowledgement trims whitespace.
// Persistence continues to compare the submitted snapshot with the canonical response.
export function EditingTextField({ value, onChange, onBlur, ...props }: TextFieldProps) {
  const owner = useContext(HikeDraftEditing)
  const [typed, setTyped] = useState<string>()
  return (
    <TextField
      {...props}
      value={owner && typed !== undefined && typed.trim() === (value ?? '') ? typed : value}
      onChange={(event) => {
        if (owner) {
          setTyped(event.target.value)
        }
        onChange?.(event)
      }}
      onBlur={(event) => {
        setTyped(undefined)
        onBlur?.(event)
      }}
    />
  )
}
