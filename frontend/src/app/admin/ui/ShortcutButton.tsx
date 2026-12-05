import { useSyncExternalStore } from 'react'
import { Box, Button, type ButtonProps } from '@mui/material'

type Shortcut = Readonly<{
  mac: { label: string; key: string }
  other: { label: string; key: string }
}>

const subscribe = () => () => undefined
export type ShortcutPlatform = 'mac' | 'other'

let browserPlatform: ShortcutPlatform | undefined
const getPlatform = () => (browserPlatform ??= /Mac/i.test(navigator.platform) ? 'mac' : 'other')

export function useShortcutHint(serverPlatform: ShortcutPlatform = 'other') {
  return useSyncExternalStore(subscribe, getPlatform, () => serverPlatform)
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
