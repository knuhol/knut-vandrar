export function openShortcutDestination(
  href: string,
  newTab: boolean,
  navigate?: (href: string) => void,
) {
  if (newTab) {
    window.open(href, '_blank', 'noopener')
  } else if (navigate) {
    navigate(href)
  } else {
    window.location.assign(href)
  }
}
