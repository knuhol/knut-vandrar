import type { LngLatLike, Map, Popup } from 'maplibre-gl'

import styles from './PublicMap.module.scss'

const openPopups = new WeakMap<Map, Popup>()

export function openMapDetails(
  PopupClass: typeof Popup,
  map: Map,
  coordinates: LngLatLike,
  content: HTMLDivElement,
  closeLabel: string,
  { keepOpen = false, accessibleTitle }: { keepOpen?: boolean; accessibleTitle?: string } = {},
) {
  openPopups.get(map)?.remove()
  const popup = new PopupClass({
    className: styles.mapDetailsPopup,
    focusAfterOpen: false,
    closeOnClick: !keepOpen,
    maxWidth: '',
  })
    .setLngLat(coordinates)
    .setDOMContent(content)
    .addTo(map)
  popup.getElement().dataset.mapPopup = ''
  openPopups.set(map, popup)
  popup.once('close', () => {
    if (openPopups.get(map) === popup) {
      openPopups.delete(map)
    }
  })
  const panel = content.parentElement
  const heading = accessibleTitle ?? content.querySelector('h2')?.textContent
  if (heading) {
    panel?.setAttribute('role', 'dialog')
    panel?.setAttribute('aria-label', heading)
  }
  const close = panel?.querySelector<HTMLButtonElement>('.maplibregl-popup-close-button')
  close?.setAttribute('aria-label', closeLabel)
  close?.classList.add('focus-inset')
  close?.setAttribute('data-keyboard-focus-only', '')

  return { popup, close }
}
