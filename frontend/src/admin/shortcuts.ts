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

export const hikeArrowShortcuts = {
  keys: 'ArrowLeft ArrowRight',
  label: messages.keyboardShortcuts.hikeNavigation,
}

export function allowsHikeArrowShortcut(event: globalThis.KeyboardEvent) {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest(
      '[contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="spinbutton"], [role="radio"], [role="radiogroup"], [role="grid"], [role="tree"], [role="toolbar"], [draggable="true"][aria-pressed="true"]',
    )
  ) {
    return false
  }

  const sectionsToggle = document.querySelector('[data-section-index] button[data-open]')
  const sectionsOpen = sectionsToggle && getComputedStyle(sectionsToggle).display !== 'none'

  return (
    !sectionsOpen &&
    !document.querySelector(
      '[role="alertdialog"], [role="combobox"][aria-expanded="true"], [aria-haspopup]:not([aria-haspopup="false"])[aria-expanded="true"]',
    )
  )
}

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
