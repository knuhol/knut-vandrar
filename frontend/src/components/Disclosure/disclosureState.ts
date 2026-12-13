export const DISCLOSURE_EXPANSION_EVENT = 'disclosure-expansion'

export function setDisclosureExpanded(element: HTMLDetailsElement, expanded: boolean) {
  element.dispatchEvent(new CustomEvent(DISCLOSURE_EXPANSION_EVENT, { detail: expanded }))
}
