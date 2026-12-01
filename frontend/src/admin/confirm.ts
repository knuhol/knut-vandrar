import type messages from './messages/en.json'

export type ConfirmAction = keyof typeof messages.confirmActions
export type Decision = boolean | 'saved'
export interface Confirmation {
  subject?: string
  allowSaved: boolean
  action: ConfirmAction
  detail: string
  resolve: (value: Decision) => void
}

function ask(
  action: ConfirmAction,
  detail: string,
  allowSaved: boolean,
  subject?: string,
): Promise<Decision> {
  return new Promise((resolve) => {
    const event = new CustomEvent<Confirmation>('admin-confirm', {
      cancelable: true,
      detail: { action, detail, allowSaved, resolve, subject },
    })
    if (window.dispatchEvent(event)) {
      resolve(false)
    }
  })
}

export async function confirmAdmin(action: ConfirmAction, detail: string, subject?: string) {
  return (await ask(action, detail, false, subject)) === true
}

export function resolveFieldConflict(detail: string) {
  return ask('conflict', detail, true)
}
