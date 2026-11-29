import styles from './RouteMap.module.css'
import { outlineViewBoxSize, stageRoute, type OutlineShape } from '@/icons/OutdoorIcons'

const paths = {
  ascent: 'M3 17l6-6 4 4 8-9m-6 0h6v6',
  descent: 'M3 7l6 6 4-4 8 9m-6 0h6v-6',
  completed: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12l3 3 7-7',
  pending:
    'M9 3.5a9 9 0 0 1 6 0m4 3a9 9 0 0 1 2 5m-1.5 5a9 9 0 0 1-4.5 4m-6 0a9 9 0 0 1-4.5-4M3 11.5a9 9 0 0 1 2-5',
  skipped: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M8 12h8',
  arrival: 'M13 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4m-9-8h10m-4-4 4 4-4 4',
  departure: 'M11 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m9-8H10m6-4 4 4-4 4',
  duration: 'M12 3a9 9 0 1 0 9 11 7 7 0 0 1-9-11z',
  presumed: 'M12 3a9 9 0 1 0 9 11 7 7 0 0 1-9-11z M19 3v6m-3-3h6',
} as const

export function detailOutlineIcon(shapes: readonly OutlineShape[]) {
  const ns = 'http://www.w3.org/2000/svg'
  const icon = document.createElementNS(ns, 'svg')
  icon.setAttribute('viewBox', `0 0 ${String(outlineViewBoxSize)} ${String(outlineViewBoxSize)}`)
  icon.setAttribute('aria-hidden', 'true')
  icon.classList.add(styles.detailIcon)
  for (const [tag, attributes] of shapes) {
    const shape = document.createElementNS(ns, tag)
    for (const [name, value] of Object.entries(attributes)) {
      shape.setAttribute(name, String(value))
    }
    icon.append(shape)
  }
  return icon
}

export function detailIcon(name: keyof typeof paths | 'route') {
  return detailOutlineIcon(name === 'route' ? stageRoute.shapes : [['path', { d: paths[name] }]])
}

export function detailText<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
) {
  const element = document.createElement(tag)
  if (text) {
    element.textContent = text
  }
  if (className) {
    element.className = className
  }
  return element
}

export function detailGroup(...children: Node[]) {
  const group = detailText('div', undefined, styles.detailGroup)
  group.append(...children)
  return group
}

export function detailRow(icon: keyof typeof paths, ...children: Node[]) {
  const row = detailText('div', undefined, styles.detailRow)
  const copy = detailText('div')
  copy.append(...children)
  row.append(detailIcon(icon), copy)
  return row
}
