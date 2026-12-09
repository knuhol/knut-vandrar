import { useRef } from 'react'
import { IconButton, InputAdornment, TextField } from '@mui/material'
import { IconSearch, IconX } from '@tabler/icons-react'

import messages from '@/admin/messages/en.json'

export function SearchInput({
  label,
  value,
  onChange,
  placeholder = label,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <TextField
      inputRef={input}
      value={value}
      placeholder={placeholder}
      slotProps={{
        htmlInput: { 'aria-label': label },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <IconSearch size={18} aria-hidden />
            </InputAdornment>
          ),
          endAdornment: value ? (
            <InputAdornment position="end">
              <IconButton
                size="small"
                edge="end"
                aria-label={messages.globalSearch.clear}
                onClick={() => {
                  onChange('')
                  input.current?.focus()
                }}
              >
                <IconX size={18} aria-hidden />
              </IconButton>
            </InputAdornment>
          ) : undefined,
        },
      }}
      onChange={(event) => {
        onChange(event.target.value)
      }}
    />
  )
}
