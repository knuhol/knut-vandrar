import type { KeyboardEvent } from 'react'

export function saveFormShortcut(event: KeyboardEvent<HTMLFormElement>) {
  if (
    event.key !== 'Enter' ||
    event.metaKey === event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    event.repeat ||
    event.nativeEvent.isComposing ||
    !(event.target instanceof HTMLElement) ||
    event.target.closest('form') !== event.currentTarget
  ) {
    return
  }

  const submit = event.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]')
  if (submit && !submit.disabled) {
    event.preventDefault()
    event.currentTarget.requestSubmit(submit)
  }
}
