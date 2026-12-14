'use client'

import { useEffect, useRef } from 'react'

import styles from './PublicHikeStatus.module.scss'

let canvas: CanvasRenderingContext2D | null | undefined
const offsets = new Map<string, number>()

export function StatusLabel({ text }: { text: string }) {
  const label = useRef<HTMLSpanElement>(null)
  const baseline = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const element = label.current
    const marker = baseline.current
    if (!element || !marker || !('fonts' in document)) {
      return
    }

    const { fontSize, fontFamily, fontWeight, lineHeight } = getComputedStyle(element)
    const font = `${fontWeight} ${fontSize} ${fontFamily}`
    const key = `${font}/${lineHeight}/${text}`
    let active = true

    const align = () => {
      if (!active) {
        return
      }

      let offset = offsets.get(key)
      if (offset === undefined) {
        canvas ??= document.createElement('canvas').getContext('2d')
        if (!canvas) {
          return
        }

        canvas.font = font
        const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } =
          canvas.measureText(text)
        const box = element.getBoundingClientRect()
        const baselineOffset = marker.getBoundingClientRect().top - box.top
        const inkCenter = baselineOffset + (descent - ascent) / 2
        offset = box.height / 2 - inkCenter
        if (!Number.isFinite(offset) || box.height === 0) {
          return
        }
        offsets.set(key, offset)
      }

      element.style.setProperty('--status-label-offset', `${String(offset)}px`)
    }

    if (document.fonts.check(font, text)) {
      align()
    } else {
      void document.fonts.load(font, text).then(align, () => undefined)
    }

    return () => {
      active = false
      element.style.removeProperty('--status-label-offset')
    }
  }, [text])

  return (
    <span ref={label} className={styles.label}>
      {text}
      <span ref={baseline} className={styles.baseline} aria-hidden="true" />
    </span>
  )
}
