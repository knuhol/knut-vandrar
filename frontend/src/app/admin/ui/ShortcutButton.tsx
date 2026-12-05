import { useSyncExternalStore } from 'react'
import { Box, Button, type ButtonProps } from '@mui/material'

type Shortcut = Readonly<{
  mac: { label: string; key: string }
  other: { label: string; key: string }
}>

const subscribe = () => () => undefined
const isMac = () => /Mac/i.test(navigator.platform)
const serverIsMac = () => false

export function useShortcutHint() {
  return useSyncExternalStore(subscribe, isMac, serverIsMac) ? 'mac' : 'other'
}

export function ShortcutButton({
  shortcut,
  children,
  ...props
}: ButtonProps & { shortcut: Shortcut }) {
  const hint = shortcut[useShortcutHint()]

  return (
    <Button {...props} aria-keyshortcuts={hint.key}>
      {children}
      <Box
        component="kbd"
        aria-hidden
        sx={{
          ml: 1,
          px: 0.625,
          borderRadius: 0.5,
          bgcolor: 'color-mix(in srgb, currentColor 12%, transparent)',
          typography: 'caption',
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
          '@media (any-pointer: coarse) and (any-hover: none)': { display: 'none' },
          '@media (any-pointer: fine)': { display: 'inline-block' },
        }}
      >
        {hint.label}
      </Box>
    </Button>
  )
}
