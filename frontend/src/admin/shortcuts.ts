import type { KeyboardEvent } from 'react'
import messages from './messages/en.json'

export const commandEnterShortcut = {
  mac: { label: messages.keyboardShortcuts.commandEnter, key: 'Meta+Enter' },
  other: { label: messages.keyboardShortcuts.controlEnter, key: 'Control+Enter' },
} as const

export const commandShiftEnterShortcut = {
  mac: { label: messages.keyboardShortcuts.commandShiftEnter, key: 'Meta+Shift+Enter' },
  other: { label: messages.keyboardShortcuts.controlShiftEnter, key: 'Control+Shift+Enter' },
} as const

export function isCommandEnter(event: KeyboardEvent | globalThis.KeyboardEvent, shift = false) {
  return (
    event.key === 'Enter' &&
    event.metaKey !== event.ctrlKey &&
    !event.altKey &&
    event.shiftKey === shift &&
    !event.defaultPrevented &&
    !event.repeat &&
    !('nativeEvent' in event ? event.nativeEvent : event).isComposing
  )
}

export function submitSaveForm(
  form: HTMLFormElement,
  event: KeyboardEvent | globalThis.KeyboardEvent,
) {
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')
  if (submit && !submit.disabled) {
    event.preventDefault()
    form.requestSubmit(submit)
  }
}

export function saveFormShortcut(event: KeyboardEvent<HTMLFormElement>) {
  if (
    isCommandEnter(event) &&
    event.target instanceof HTMLElement &&
    event.target.closest('form') === event.currentTarget
  ) {
    submitSaveForm(event.currentTarget, event)
  }
}
