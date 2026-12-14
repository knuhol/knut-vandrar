import { useSyncExternalStore } from 'react'
import { Box, Button, type ButtonProps } from '@mui/material'
import styles from './ShortcutButton.module.scss'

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
      <Box component="kbd" aria-hidden className={styles.shortcut}>
        {hint.label}
      </Box>
    </Button>
  )
}
