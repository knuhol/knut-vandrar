import { createContext, useContext, useState, useSyncExternalStore } from 'react'
import { TextField, type TextFieldProps } from '@mui/material'
import type { SxProps, Theme } from '@mui/material/styles'

export const HikeDraftEditing = createContext(false)

const subscribe = () => () => undefined
const supportsFieldSizing = () =>
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('field-sizing', 'content')
const serverFieldSizing = () => false

type SxList = Extract<SxProps<Theme>, readonly unknown[]>

function isSxList(sx?: SxProps<Theme>): sx is SxList {
  return Array.isArray(sx)
}

// Keep the active browser editing buffer when a draft acknowledgement trims whitespace.
// Persistence continues to compare the submitted snapshot with the canonical response.
export function EditingTextField({ value, onChange, onBlur, ...props }: TextFieldProps) {
  const owner = useContext(HikeDraftEditing)
  const [typed, setTyped] = useState<string>()
  const supportsNativeSize = useSyncExternalStore(subscribe, supportsFieldSizing, serverFieldSizing)
  const inputOptions = props.slotProps?.input
  const native =
    props.multiline &&
    supportsNativeSize &&
    typeof inputOptions !== 'function' &&
    !inputOptions?.inputComponent
  const minRows = props.rows ?? props.minRows ?? 1
  const maxRows = props.rows ?? props.maxRows
  const sizing: SxList[number] = {
    '& textarea': {
      fieldSizing: 'content',
      minBlockSize: `${String(minRows)}lh`,
      maxBlockSize: maxRows ? `${String(maxRows)}lh` : undefined,
    },
  }
  const inputStyle = typeof inputOptions === 'object' ? inputOptions.sx : undefined
  const inputStyles = isSxList(inputStyle) ? inputStyle : [inputStyle ?? false]
  return (
    <TextField
      {...props}
      slotProps={
        native
          ? {
              ...props.slotProps,
              input: {
                ...inputOptions,
                inputComponent: 'textarea',
                sx: [...inputStyles, sizing],
              },
            }
          : props.slotProps
      }
      value={
        owner && typed !== undefined && (typed === value || typed.trim() === (value ?? ''))
          ? typed
          : value
      }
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
