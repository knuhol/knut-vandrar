import type messages from './messages/en.json'

export type ConfirmAction = keyof typeof messages.confirmActions
export type Decision = boolean | 'saved'
export interface ConfirmationText {
  expected: string
  label: string
  backLabel: string
}

export interface Confirmation {
  subject?: string
  requestCount?: number
  allowSaved: boolean
  action: ConfirmAction
  detail: string
  text?: ConfirmationText
  resolve: (value: Decision) => void
}

function ask(
  action: ConfirmAction,
  detail: string,
  allowSaved: boolean,
  subject?: string,
  text?: ConfirmationText,
  requestCount?: number,
): Promise<Decision> {
  return new Promise((resolve) => {
    const event = new CustomEvent<Confirmation>('admin-confirm', {
      cancelable: true,
      detail: { action, detail, allowSaved, resolve, subject, text, requestCount },
    })
    if (window.dispatchEvent(event)) {
      resolve(false)
    }
  })
}

export async function confirmAdmin(
  action: ConfirmAction,
  detail: string,
  subject?: string,
  requestCount?: number,
) {
  return (await ask(action, detail, false, subject, undefined, requestCount)) === true
}

export async function confirmAdminWithText(
  action: ConfirmAction,
  detail: string,
  text: ConfirmationText,
  subject?: string,
) {
  return (await ask(action, detail, false, subject, text)) === true
}

export function resolveFieldConflict(detail: string) {
  return ask('conflict', detail, true)
}
