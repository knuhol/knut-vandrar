import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { IconRefresh, IconStar, IconTent } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import type { CardViewMode, useCardView } from './useCardView'
import styles from './CardViewSelector.module.scss'

const OPTIONS = [
  { mode: 'automatic', label: 'cardAutomatic', Icon: IconRefresh },
  { mode: 'practical', label: 'cardPractical', Icon: IconTent },
  { mode: 'ratings', label: 'ratings', Icon: IconStar },
] as const

function Selector({
  mode,
  choose,
  active,
}: {
  mode: CardViewMode
  choose: (mode: CardViewMode) => void
  active: boolean
}) {
  const t = useTranslations('Site.locations')
  const name = useId()
  const group = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = group.current
    if (!element || !active) {
      return
    }

    function measure() {
      if (!element) {
        return
      }
      const selected = element.querySelector<HTMLElement>('label:has(:checked)')
      if (selected) {
        element.style.setProperty('--indicator-x', String(selected.offsetLeft) + 'px')
        element.style.setProperty('--indicator-width', String(selected.offsetWidth) + 'px')
        element.dataset.indicatorReady = ''
      }
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const option of element.querySelectorAll('label')) {
      observer.observe(option)
    }

    return () => {
      observer.disconnect()
    }
  }, [active, mode])

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={t('cardView')}
      className={styles.pill}
      data-card-view-active={active || undefined}
      aria-hidden={!active || undefined}
      inert={!active}
    >
      <span className={styles.track} aria-hidden="true">
        <span className={styles.indicator} />
      </span>
      {OPTIONS.map(({ mode: value, label, Icon }) => (
        <label
          key={value}
          className={styles.option}
          data-automatic={value === 'automatic' || undefined}
        >
          <input
            className="visually-hidden"
            type="radio"
            name={name}
            value={value}
            aria-label={t(label)}
            checked={mode === value}
            onClick={() => {
              if (mode === value) {
                choose(value)
              }
            }}
            onChange={() => {
              choose(value)
            }}
          />
          <Icon size={20} aria-hidden="true" />
          <span className={styles.label} aria-hidden="true">
            {t(label)}
          </span>
        </label>
      ))}
    </div>
  )
}

export function CardViewSelector({
  collection,
  cardView,
  popupOpen,
}: {
  collection: RefObject<HTMLElement | null>
  cardView: ReturnType<typeof useCardView>
  popupOpen: boolean
}) {
  const { width, mode, choose } = cardView
  const anchor = useRef<HTMLDivElement>(null)
  const inline = useRef<HTMLDivElement>(null)
  const floating = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)
  const [pastInline, setPastInline] = useState(false)
  const showFloating = width === 'phone' && pastInline && !popupOpen

  useLayoutEffect(() => {
    const section = collection.current
    const position = anchor.current
    if (width !== 'phone' || !section || !position) {
      return
    }
    const header = document.querySelector<HTMLElement>('[data-site-header]')
    const visualViewport = window.visualViewport
    let frame = 0

    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const top = header?.getBoundingClientRect().bottom ?? 0
        const bottom =
          (visualViewport?.height ?? window.innerHeight) + (visualViewport?.offsetTop ?? 0)
        const inside = Boolean(
          position &&
          section &&
          position.getBoundingClientRect().bottom <= top &&
          section.getBoundingClientRect().bottom > bottom,
        )
        setPastInline(inside)
      })
    }

    const observer = new ResizeObserver(schedule)
    observer.observe(position)
    observer.observe(section)
    if (header) {
      observer.observe(header)
    }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    visualViewport?.addEventListener('resize', schedule)
    schedule()

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      visualViewport?.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
    }
  }, [collection, width])

  useLayoutEffect(() => {
    if (moveFocus.current) {
      const next = showFloating ? floating : inline
      next.current?.querySelector<HTMLInputElement>(':checked')?.focus({ preventScroll: true })
    }
  }, [showFloating])

  return (
    <div
      ref={anchor}
      onFocus={() => {
        moveFocus.current = true
      }}
      onBlur={(event) => {
        // Inert can blur the old radio after the other copy takes over.
        if (event.relatedTarget || !event.target.closest('[inert]')) {
          moveFocus.current = event.currentTarget.contains(event.relatedTarget)
        }
      }}
    >
      <div ref={inline} className={styles.inline} data-inactive={showFloating || undefined}>
        <Selector mode={mode} choose={choose} active={!showFloating} />
      </div>
      <div ref={floating} className={styles.floating} data-visible={showFloating || undefined}>
        <Selector mode={mode} choose={choose} active={showFloating} />
      </div>
    </div>
  )
}
