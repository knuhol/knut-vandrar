import messages from './messages/en.json'

export function entityActionLabel(action: keyof typeof messages.entityActions, entity: string) {
  return messages.entityActions[action].replace('{entity}', entity)
}
