import { memo, useState, useSyncExternalStore } from 'react'
import { Box, InputAdornment, TextField, type TextFieldProps } from '@mui/material'

import type { ReactNode } from 'react'
import { AdminMarkdownPreview } from '../AdminMarkdownPreview/AdminMarkdownPreview'
import { useEditorEvent } from '../useEditorEvent'
import styles from './EditingTextField.module.scss'

const subscribe = () => () => undefined
const supportsFieldSizing = () =>
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('field-sizing', 'content')
const serverFieldSizing = () => false

export type EditingTextFieldProps = TextFieldProps & {
  'data-field'?: string
  'data-admin-field-missing'?: boolean
  markdown?: boolean
  lineHeightFlag?: boolean
  languageFlag?: ReactNode
}

function sameProps<T extends object>(
  first: T | undefined,
  second: T | undefined,
  compare: (key: string, a: unknown, b: unknown) => boolean = (_, a, b) => a === b,
) {
  return (
    first === second ||
    (first !== undefined &&
      second !== undefined &&
      Object.keys(first).length === Object.keys(second).length &&
      Object.keys(first).every(
        (key) =>
          Object.hasOwn(second, key) && compare(key, first[key as keyof T], second[key as keyof T]),
      ))
  )
}

function sameSlot(a: unknown, b: unknown) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      sameProps(a as Record<string, unknown>, b as Record<string, unknown>))
  )
}

export function sameEditingTextField(first: EditingTextFieldProps, second: EditingTextFieldProps) {
  return sameProps(first, second, (key, a, b) => {
    if (key === 'slotProps') {
      return sameProps(first.slotProps, second.slotProps, (_, left, right) => sameSlot(left, right))
    }
    return a === b
  })
}

export function EditingTextField({ onChange, onBlur, onKeyDown, ...props }: EditingTextFieldProps) {
  const change = useEditorEvent<Parameters<NonNullable<TextFieldProps['onChange']>>, void>(
    (event) => onChange?.(event),
  )
  const blur = useEditorEvent<Parameters<NonNullable<TextFieldProps['onBlur']>>, void>((event) =>
    onBlur?.(event),
  )
  const keyDown = useEditorEvent<Parameters<NonNullable<TextFieldProps['onKeyDown']>>, void>(
    (event) => onKeyDown?.(event),
  )

  return <EditingControl {...props} onChange={change} onBlur={blur} onKeyDown={keyDown} />
}

const EditingControl = memo(function EditingControl({
  value,
  onChange,
  onBlur,
  markdown,
  languageFlag,
  lineHeightFlag,
  ...props
}: EditingTextFieldProps) {
  // Retain the focused DOM buffer across acknowledgements that trim input.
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
  const shown =
    typed !== undefined && (typed === value || typed.trim() === (value ?? '')) ? typed : value
  const input = (
    <TextField
      {...props}
      slotProps={
        native || languageFlag
          ? {
              ...props.slotProps,
              input: {
                ...(typeof inputOptions === 'object' && inputOptions),
                ...(native && { inputComponent: 'textarea' }),
                className: [
                  typeof inputOptions === 'object' && inputOptions.className,
                  native && styles.native,
                  languageFlag && styles.flagged,
                ]
                  .filter(Boolean)
                  .join(' '),
                style: {
                  ...(typeof inputOptions === 'object' && inputOptions.style),
                  '--admin-min-rows': String(minRows) + 'lh',
                  '--admin-max-rows': maxRows ? String(maxRows) + 'lh' : undefined,
                },
                ...(languageFlag && {
                  startAdornment: (
                    <InputAdornment
                      position="start"
                      className={styles.flag}
                      data-line-height={lineHeightFlag || undefined}
                    >
                      {languageFlag}
                    </InputAdornment>
                  ),
                }),
              },
            }
          : props.slotProps
      }
      value={shown}
      onChange={(event) => {
        setTyped(event.target.value)
        onChange?.(event)
      }}
      onBlur={(event) => {
        setTyped(undefined)
        onBlur?.(event)
      }}
    />
  )

  return markdown ? (
    <Box>
      {input}
      <AdminMarkdownPreview value={typeof shown === 'string' ? shown : ''} />
    </Box>
  ) : (
    input
  )
}, sameEditingTextField)
