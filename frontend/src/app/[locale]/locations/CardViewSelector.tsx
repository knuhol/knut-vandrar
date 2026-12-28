import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { IconRefresh, IconStar, IconTent } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import type { CardViewMode, useCardView } from './useCardView'
import styles from './CardViewSelector.module.scss'
import { motionDuration } from '@/navigation/motion'

const OPTIONS = [
  { mode: 'automatic', label: 'cardAutomatic', Icon: IconRefresh },
  { mode: 'practical', label: 'cardPractical', Icon: IconTent },
  { mode: 'ratings', label: 'ratings', Icon: IconStar },
] as const

function Selector({
  mode,
  choose,
  active,
  compact,
}: {
  mode: CardViewMode
  choose: (mode: CardViewMode) => void
  active: boolean
  compact: boolean
}) {
  const t = useTranslations('Site.locations')
  const name = useId()
  const group = useRef<HTMLDivElement>(null)
  const [tooltipDismissed, setTooltipDismissed] = useState(false)

  useEffect(() => {
    const element = group.current
    if (!active || !compact || !element) {
      return
    }

    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape' && element?.querySelector('label:hover, input:focus-visible')) {
        setTooltipDismissed(true)
      }
    }

    document.addEventListener('keydown', dismiss)

    return () => {
      document.removeEventListener('keydown', dismiss)
    }
  }, [active, compact])

  useLayoutEffect(() => {
    const element = group.current
    if (!element) {
      return
    }

    function measure() {
      if (!element) {
        return
      }
      const selected = element.querySelector<HTMLElement>('label:has(:checked)')
      if (selected && selected.offsetWidth > 0) {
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
  }, [mode])

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={t('cardView')}
      className={styles.pill}
      data-card-view-active={active || undefined}
      data-tooltip-dismissed={tooltipDismissed || undefined}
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
          onPointerEnter={() => {
            setTooltipDismissed(false)
          }}
        >
          <input
            className="visually-hidden"
            type="radio"
            name={name}
            value={value}
            aria-label={t(label)}
            checked={mode === value}
            onFocus={() => {
              setTooltipDismissed(false)
            }}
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
  const wasFloating = useRef(false)
  const flight = useRef<Animation | undefined>(undefined)
  const [pastInline, setPastInline] = useState(false)
  const showFloating = width === 'phone' && pastInline && !popupOpen

  // The parent collection ref is attached after child layout effects on a client-side mount.
  useEffect(() => {
    const section = collection.current
    const position = anchor.current
    if (width !== 'phone' || !section || !position) {
      return
    }
    const header = document.querySelector<HTMLElement>('[data-site-header]')
    const visualViewport = window.visualViewport
    let frame = 0
    let previousOffset: number | undefined

    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const top = header?.getBoundingClientRect().bottom ?? 0
        const bottom =
          (visualViewport?.height ?? window.innerHeight) + (visualViewport?.offsetTop ?? 0)
        const bounds = position.getBoundingClientRect()
        const offset = bounds.top - top
        const scrollingUnder = previousOffset !== undefined && offset < previousOffset
        const emerging = previousOffset !== undefined && offset > previousOffset
        previousOffset = offset

        if (section.getBoundingClientRect().bottom <= bottom || offset > 0) {
          setPastInline(false)
        } else if (bounds.bottom <= top || scrollingUnder) {
          setPastInline(true)
        } else if (emerging) {
          // The lower edge still controls the return to the inline selector.
          setPastInline(false)
        }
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
    if (wasFloating.current === showFloating) {
      if (popupOpen || width !== 'phone') {
        flight.current?.cancel()
      }
      return
    }
    wasFloating.current = showFloating
    const from = showFloating ? inline.current : floating.current
    const to = showFloating ? floating.current : inline.current
    const start = from?.getBoundingClientRect()
    flight.current?.cancel()

    if (start && to && width === 'phone' && !popupOpen) {
      const duration = motionDuration(to, '--duration-card-view-flight')
      if (duration) {
        const end = to.getBoundingClientRect()
        const x = Math.round(start.left - end.left)
        // Continue toward the inline anchor when it has already scrolled above the viewport.
        const fromY = Math.round(Math.max(start.top, -start.height) - end.top)
        const toY = Math.round(Math.max(end.top, -end.height) - end.top)
        flight.current = to.animate(
          [
            { transform: `translate(${String(x)}px, ${String(fromY)}px)` },
            { transform: `translateY(${String(toY)}px)` },
          ],
          { duration, easing: 'ease-in-out' },
        )
      }
    }
    if (moveFocus.current) {
      to?.querySelector<HTMLInputElement>(':checked')?.focus({ preventScroll: true })
    }
  }, [popupOpen, showFloating, width])

  useLayoutEffect(
    () => () => {
      flight.current?.cancel()
    },
    [],
  )

  return (
    <div
      className={styles.placement}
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
        <Selector
          mode={mode}
          choose={choose}
          active={!showFloating}
          compact={width !== 'desktop'}
        />
      </div>
      <div ref={floating} className={styles.floating} data-visible={showFloating || undefined}>
        <Selector mode={mode} choose={choose} active={showFloating} compact />
      </div>
    </div>
  )
}
