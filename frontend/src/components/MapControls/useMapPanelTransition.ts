'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'

import { motionDuration } from '@/navigation/motion'

type PanelRect = { top: number; left: number; width: number; height: number }
type PanelSnapshot = { element: HTMLElement; opacity: string; scroll: number }
type PanelFrame = {
  element: HTMLDivElement
  rect: PanelRect
  borderRadius: string
  boxShadow: string
  control: { top: number; left: number }
  snapshots: PanelSnapshot[]
  expanded: boolean
}

function pixels(value: number) {
  return `${String(value)}px`
}

function frame(element: HTMLDivElement, control: HTMLButtonElement): PanelFrame | undefined {
  const parent = element.offsetParent
  if (!parent) {
    return undefined
  }
  const origin = parent.getBoundingClientRect()
  const box = element.getBoundingClientRect()
  const button = control.getBoundingClientRect()
  const { borderRadius, boxShadow } = getComputedStyle(element)

  return {
    element,
    rect: {
      top: box.top - origin.top,
      left: box.left - origin.left,
      width: box.width,
      height: box.height,
    },
    borderRadius,
    boxShadow,
    control: { top: button.top - box.top, left: button.left - box.left },
    snapshots: [],
    expanded: element.dataset.minimised === undefined,
  }
}

function panelKeyframe({ rect, borderRadius, boxShadow }: PanelFrame): Keyframe {
  return {
    position: 'absolute',
    margin: '0',
    right: 'auto',
    bottom: 'auto',
    top: pixels(rect.top),
    left: pixels(rect.left),
    width: pixels(rect.width),
    height: pixels(rect.height),
    borderRadius,
    boxShadow,
  }
}

function captureContent(content: HTMLElement): PanelSnapshot {
  const snapshot = content.cloneNode(true) as HTMLElement
  const { width, height } = content.getBoundingClientRect()
  snapshot.removeAttribute('id')
  for (const element of snapshot.querySelectorAll('[id]')) {
    element.removeAttribute('id')
  }
  const entering = content.querySelectorAll<HTMLElement>('.content-enter')
  for (const [index, copy] of snapshot.querySelectorAll<HTMLElement>('.content-enter').entries()) {
    const shown = getComputedStyle(entering[index])
    copy.classList.remove('content-enter')
    copy.style.opacity = shown.opacity
    copy.style.transform = shown.transform
  }
  snapshot.inert = true
  snapshot.setAttribute('aria-hidden', 'true')
  snapshot.dataset.mapPanelSnapshot = ''
  Object.assign(snapshot.style, {
    position: 'absolute',
    inset: '0 auto auto 0',
    width: pixels(width),
    height: pixels(height),
  })

  return {
    element: snapshot,
    opacity: getComputedStyle(content).opacity,
    scroll: content.scrollTop,
  }
}

export function useMapPanelTransition(
  panel: RefObject<HTMLDivElement | null>,
  control: RefObject<HTMLButtonElement | null>,
  expanded: boolean,
  view: string | null,
  fullscreen: boolean,
) {
  const content = useRef<HTMLDivElement>(null)
  const previous = useRef<PanelFrame | undefined>(undefined)
  const cleanup = useRef<(() => void) | undefined>(undefined)

  function capture() {
    if (
      !panel.current ||
      !control.current ||
      !motionDuration(panel.current, '--duration-map-overlay')
    ) {
      return
    }
    const start = frame(panel.current, control.current)
    if (start) {
      const visible = [
        ...panel.current.querySelectorAll<HTMLElement>(':scope > [data-map-panel-snapshot]'),
      ]
      if (content.current && !content.current.hidden) {
        visible.push(content.current)
      }
      start.snapshots = visible
        .map((item) => captureContent(item))
        .filter(({ opacity }) => Number(opacity) > 0.02)
    }
    previous.current = start
  }

  useLayoutEffect(() => {
    const start = previous.current
    previous.current = undefined
    cleanup.current?.()
    const element = panel.current
    const button = control.current
    const face = content.current
    if (!start || !element || !button || !face || start.element !== element) {
      return
    }
    const end = frame(element, button)
    const duration = motionDuration(element, '--duration-map-overlay')
    if (!end || duration === 0) {
      return
    }

    const style = getComputedStyle(element)
    const anchored =
      start.expanded && expanded && style.getPropertyValue('--panel-dock').trim() === 'bottom'
    const timing = {
      duration,
      easing: style.getPropertyValue('--ease-entrance').trim() || 'ease-out',
      fill: 'both',
    } as const
    element.toggleAttribute('data-map-panel-transition', true)
    element.prepend(...start.snapshots.map((snapshot) => snapshot.element))
    const outgoing = start.snapshots.map(({ element: snapshot, opacity, scroll }) => {
      snapshot.scrollTop = scroll
      return snapshot.animate(
        anchored
          ? [{ opacity }, { opacity: 0 }]
          : [{ opacity }, { opacity: 0, offset: 0.65 }, { opacity: 0 }],
        timing,
      )
    })
    const box = element.animate(
      [start, end].map((state) =>
        anchored ? { height: pixels(state.rect.height) } : panelKeyframe(state),
      ),
      timing,
    )
    const buttonMoved =
      start.control.top !== end.control.top || start.control.left !== end.control.left
    const buttonMotion =
      anchored && !buttonMoved
        ? undefined
        : button.animate(
            [start.control, end.control].map(({ top, left }) => ({
              top: pixels(top),
              left: pixels(left),
              right: 'auto',
            })),
            timing,
          )
    const incoming = face.hidden
      ? undefined
      : face.animate(
          anchored
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { opacity: 0, width: pixels(end.rect.width) },
                {
                  opacity: 0,
                  offset: start.snapshots.length > 0 ? 0.2 : 0.04,
                  width: pixels(end.rect.width),
                },
                { opacity: 1, width: pixels(end.rect.width) },
              ],
          timing,
        )

    function finish() {
      box.cancel()
      buttonMotion?.cancel()
      incoming?.cancel()
      for (const animation of outgoing) {
        animation.cancel()
      }
      for (const snapshot of start?.snapshots ?? []) {
        snapshot.element.remove()
      }
      element?.removeAttribute('data-map-panel-transition')
      cleanup.current = undefined
    }
    cleanup.current = finish
    box.onfinish = finish
  }, [control, expanded, fullscreen, panel, view])

  useLayoutEffect(
    () => () => {
      cleanup.current?.()
    },
    [],
  )

  return { content, capture }
}
