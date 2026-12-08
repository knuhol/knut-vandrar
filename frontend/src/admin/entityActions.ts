import { ApiError } from './client'
import messages from './messages/en.json'

export function entityActionLabel(action: keyof typeof messages.entityActions, entity: string) {
  return messages.entityActions[action].replace('{entity}', entity)
}

export function entityActionErrors(error: unknown, fallback: string): string[] {
  return error instanceof ApiError && error.issues.length > 0
    ? error.issues.map(({ message }) => message)
    : [error instanceof Error ? error.message : fallback]
}
