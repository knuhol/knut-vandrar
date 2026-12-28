'use client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations, useFormatter } from 'next-intl'
import {
  IconAdjustmentsHorizontal,
  IconX,
  IconChevronDown,
  IconChevronUp,
} from '@tabler/icons-react'
import styles from './Filters.module.scss'
import type { Destination } from '@/api/locations'
import { nights, monthName, markings, type CardData } from '@/locations/presentation'
import { starIcon, StarRating } from '@/components/StarRating/StarRating'
import { waterIcons } from '@/icons/hiking'
import { accommodationAppearance } from '@/icons/accommodation'
import { accommodationType, compareWaterSources, waterSources } from '@/hiking/presentation'

export type Criteria = Partial<Record<string, string[]>>
type Category = 'navigation' | 'water' | 'accommodation' | 'season' | 'ratings'
const categories: Category[] = ['navigation', 'accommodation', 'water', 'season', 'ratings']
const scores = [
  'facilities',
  'maintenance',
  'resupplies',
  'public_transport',
  'difficulty',
] as const
const waymarks = Object.keys(markings)
function ratingKey(name: string) {
  return (name === 'difficulty' ? 'max_' : 'min_') + name
}

export function useFilterLabels() {
  const format = useFormatter()
  const t = useTranslations('Site')
  const groups: Partial<Record<string, Record<string, string>>> = {
    waymarking: Object.fromEntries(
      waymarks.map((key) => [key, t(`locations.waymarking.${key}`, { kind: 'any' })]),
    ),
    terrain: { lowland: t('locations.terrain.lowland'), mountain: t('locations.terrain.mountain') },
    hiking_months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [index + 1, monthName(format, index + 1)]),
    ),
    water_sources: Object.fromEntries(
      waterSources.map((key) => [key, t(`practicalities.waterSources.${key}`)]),
    ),
    overnight_options: Object.fromEntries(
      nights.map((key) => [key, t(`accommodation.${accommodationType(key)}`)]),
    ),
  }
  function rating(name: string) {
    return t(`trailRatings.${name === 'public_transport' ? 'publicTransport' : name}.label`)
  }
  function threshold(name: string, value: string) {
    const prefix = name === 'difficulty' ? 'maximum' : 'minimum'
    return `${t(`locations.${prefix}`)} ${format.number(Number(value) / 2)} ★`
  }

  return { groups, rating, threshold }
}

function OptionIcon({ group, value }: { group: string; value: string }) {
  if (group === 'water_sources') {
    const Icon = waterIcons[value as keyof typeof waterIcons]
    return <Icon size={18} aria-hidden="true" />
  }
  if (group !== 'overnight_options') {
    return null
  }
  const { Icon } = accommodationAppearance(accommodationType(value))

  return <Icon size={18} aria-hidden="true" />
}

export function Exclusion({
  item,
  failures,
  criteria,
  labels,
}: {
  item: CardData
  failures: NonNullable<Destination['failures']>
  criteria: Criteria
  labels: ReturnType<typeof useFilterLabels>
}) {
  const t = useTranslations('Site')
  const { groups, rating, threshold } = labels

  return (
    <div className={styles.exclusion}>
      <strong>{t('locations.excluded')}</strong>
      {failures.map(({ criterion, reason, missing }) => {
        const key = ratingKey(criterion)
        const score = criteria[key]?.at(0)
        const actual = item.location.ratings?.[criterion as (typeof scores)[number]]
        if (missing?.length) {
          const values =
            criterion === 'water_sources' ? missing.toSorted(compareWaterSources) : missing
          const unavailable =
            criterion === 'hiking_months' ? 'locations.outOfSeason' : 'locations.unavailable'

          return values.map((value) => (
            <div key={criterion + String(value)}>
              <span>
                <OptionIcon group={criterion} value={String(value)} />
                {groups[criterion]?.[value]}
              </span>
              <span>{t(reason === 'unknown' ? 'locations.unknown' : unavailable)}</span>
            </div>
          ))
        }
        const values = criteria[criterion] ?? []
        const label = score
          ? rating(criterion)
          : values.map((value) => groups[criterion]?.[value]).join(', ')
        let detail: ReactNode
        if (reason === 'outside_range' && actual != null && score) {
          detail = (
            <>
              <StarRating value={actual / 2} compact />
              <strong>{threshold(criterion, score)}</strong>
            </>
          )
        } else if (reason === 'not_applicable') {
          detail = t('starRating.notApplicable')
        } else {
          detail = t(`locations.${reason === 'not_selected' ? 'notSelected' : reason}`)
        }

        return (
          <div key={criterion}>
            <span>
              {values.length === 1 && <OptionIcon group={criterion} value={String(values[0])} />}
              {label}
            </span>
            {reason === 'outside_range' ? detail : <span>{detail}</span>}
          </div>
        )
      })}
    </div>
  )
}

function RatingInput({
  name,
  label,
  value,
  change,
}: {
  name: string
  label: string
  value?: string
  change: (value: string) => void
}) {
  const t = useTranslations('Site')
  const operator = t(name.startsWith('max_') ? 'locations.atMost' : 'locations.atLeast')

  return (
    <fieldset className={styles.rating} data-difficulty={name === 'max_difficulty' || undefined}>
      <legend className="visually-hidden">
        {label} {operator}
      </legend>
      <span>
        {label}
        <small data-active={value !== undefined || undefined}>
          {operator} {value === undefined ? '' : t('locations.stars', { value: Number(value) / 2 })}
        </small>
      </span>
      <div className={styles.stars}>
        <span className={styles.scale}>
          {[1, 2, 3, 4, 5].map((star) => {
            const Icon = starIcon(Number(value) / 2, star)

            return <Icon key={star} size={22} aria-hidden="true" />
          })}
          <input
            type="range"
            name={name}
            min={0}
            max={5}
            step={0.5}
            aria-label={`${label} ${operator}`}
            aria-valuetext={
              value === undefined
                ? t('locations.any')
                : t('locations.stars', { value: Number(value) / 2 })
            }
            value={Number(value ?? 0) / 2}
            onChange={(event) => {
              change(event.target.valueAsNumber === 0 ? '' : String(event.target.valueAsNumber * 2))
            }}
          />
        </span>
        <button
          type="button"
          aria-pressed={value === undefined}
          aria-label={t('locations.clearRating', { label })}
          onClick={() => {
            change('')
          }}
        >
          {t('locations.any')}
        </button>
      </div>
    </fieldset>
  )
}

export function Filters({
  criteria,
  labels,
  apply,
  heading,
  cardView,
  onPopupChange,
}: {
  criteria: Criteria
  labels: ReturnType<typeof useFilterLabels>
  apply: (criteria: Criteria) => void
  heading?: ReactNode
  cardView?: ReactNode
  onPopupChange?: (open: boolean) => void
}) {
  const t = useTranslations('Site.locations')
  const format = useFormatter()
  const [expanded, setExpanded] = useState(false)
  const [open, setOpen] = useState<Category>()
  const { groups, rating } = labels
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    onPopupChange?.(open !== undefined)
  }, [open, onPopupChange])
  useLayoutEffect(() => {
    const element = panel.current
    const anchor = trigger.current
    if (!element || !anchor) {
      return
    }
    function position() {
      if (!element || !anchor) {
        return
      }
      const x = anchor.getBoundingClientRect().left
      const inset = root.current?.getBoundingClientRect().left ?? 12
      const right = document.documentElement.clientWidth - inset - element.offsetWidth
      const offset = Math.max(Math.min(inset, 12), Math.min(x, right)) - x
      element.style.left = String(offset) + 'px'
      element.style.setProperty('--pointer', String(anchor.offsetWidth / 2 - offset) + 'px')
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(element)
    observer.observe(anchor)
    window.addEventListener('resize', position)

    return () => {
      window.removeEventListener('resize', position)
      observer.disconnect()
    }
  }, [open])
  // Wrapped chips can add a row above the open popover mid-drag on narrow screens.
  const beforeEdit = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (open && panel.current && beforeEdit.current !== undefined) {
      const shift = panel.current.getBoundingClientRect().top - beforeEdit.current
      if (shift) {
        window.scrollBy({ top: shift, behavior: 'instant' })
      }
    }
    beforeEdit.current = undefined
  }, [criteria, open])

  function change(key: string, values: string[]) {
    beforeEdit.current = panel.current?.getBoundingClientRect().top
    const next = { ...criteria }
    if (values.length > 0) {
      next[key] = key === 'water_sources' ? values.toSorted(compareWaterSources) : values
    } else {
      delete next[key]
    }
    apply(next)
  }
  function close(restore = false) {
    setOpen(undefined)
    if (restore) {
      trigger.current?.focus({ preventScroll: true })
    }
  }
  useEffect(() => {
    if (!open) {
      return
    }
    function outside(event: MouseEvent) {
      if (
        event.target instanceof Element &&
        !root.current?.contains(event.target.closest('[data-location-filters]'))
      ) {
        close(
          document.activeElement === document.body ||
            Boolean(panel.current?.contains(document.activeElement)),
        )
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('click', outside)

    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('click', outside)
    }
  })
  function choices(key: string, title: string, single = false) {
    const selected = criteria[key] ?? []
    const active = key === 'waymarking' && selected.length === 0 ? waymarks : selected

    return (
      <fieldset>
        <legend>{title}</legend>
        <div className={styles.choices} data-group={key}>
          {Object.entries(single ? { '': t('any'), ...groups[key] } : (groups[key] ?? {})).map(
            ([value, label]) => {
              const checked = value ? active.includes(value) : active.length === 0
              return (
                <label key={value}>
                  <input
                    type={single ? 'radio' : 'checkbox'}
                    name={key}
                    aria-label={key === 'hiking_months' ? label : undefined}
                    checked={checked}
                    disabled={key === 'waymarking' && checked && active.length === 1}
                    onChange={() => {
                      let values = [value]
                      if (!single) {
                        values = checked ? active.filter((v) => v !== value) : [...active, value]
                      }
                      const all = key === 'waymarking' && values.length === waymarks.length
                      change(key, !value || all ? [] : values)
                    }}
                  />
                  <OptionIcon group={key} value={value} />
                  {key === 'hiking_months' ? monthName(format, Number(value), 'short') : label}
                </label>
              )
            },
          )}
        </div>
      </fieldset>
    )
  }
  function options(category: Category) {
    switch (category) {
      case 'navigation':
        return (
          <>
            {choices('waymarking', t('marking'))}
            {choices('terrain', t('land'), true)}
          </>
        )
      case 'water':
        return choices('water_sources', t('waterHint'))
      case 'season':
        return choices('hiking_months', t('seasonHint'))
      case 'accommodation':
        return choices('overnight_options', t('accommodationHint'))
      case 'ratings':
        return scores.map((name) => {
          const key = ratingKey(name)
          return (
            <RatingInput
              key={key}
              name={key}
              label={rating(name)}
              value={criteria[key]?.[0]}
              change={(value) => {
                if (value !== (criteria[key]?.[0] ?? '')) {
                  change(key, value ? [value] : [])
                }
              }}
            />
          )
        })
    }
  }

  return (
    <div className={styles.filters} ref={root} data-with-card-view={Boolean(cardView) || undefined}>
      <div
        className={styles.controls}
        data-with-criteria={Object.keys(criteria).length > 0 || undefined}
      >
        {heading && <div className={styles.heading}>{heading}</div>}
        <div
          className={`${styles.row} ${styles.summary}`}
          role="group"
          aria-label={t('filters')}
          data-location-filters=""
        >
          <button
            type="button"
            ref={toggle}
            className={styles.toggle}
            aria-expanded={expanded}
            onClick={() => {
              close()
              setExpanded(!expanded)
            }}
          >
            <IconAdjustmentsHorizontal size={16} aria-hidden="true" />
            {t('filters')}
            {expanded ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>
          {Object.keys(criteria).length > 0 && (
            <div className={styles.chips}>
              {Object.entries(criteria).flatMap(([key, values]) =>
                (values ?? []).map((value) => {
                  const name = key.slice(4)
                  const label =
                    groups[key]?.[value] ??
                    `${rating(name)} ${name === 'difficulty' ? '≤' : '≥'} ${t('stars', { value: Number(value) / 2 })}`

                  return (
                    <button
                      key={key + value}
                      type="button"
                      className={styles.chip}
                      data-rating={!groups[key] || undefined}
                      aria-label={t('remove', { label })}
                      onClick={({ currentTarget, detail }) => {
                        close()
                        const adjacent =
                          currentTarget.nextElementSibling ?? currentTarget.previousElementSibling
                        const target =
                          adjacent instanceof HTMLButtonElement ? adjacent : toggle.current
                        target?.focus({ preventScroll: detail > 0 })
                        change(
                          key,
                          (values ?? []).filter((v) => v !== value),
                        )
                      }}
                    >
                      {label}
                      <IconX size={15} />
                    </button>
                  )
                }),
              )}
            </div>
          )}
          {Object.keys(criteria).length > 0 && (
            <button
              type="button"
              className={styles.clear}
              onClick={({ detail }) => {
                close()
                toggle.current?.focus({ preventScroll: detail > 0 })
                apply({})
              }}
            >
              {t('clear')}
            </button>
          )}
        </div>
        {cardView && <div className={styles.cardView}>{cardView}</div>}
      </div>
      <div
        className={styles.disclosure}
        data-location-filters=""
        data-expanded={expanded || undefined}
        inert={!expanded}
        aria-hidden={!expanded}
      >
        <div>
          <div className={styles.row} role="group" aria-label={t('categories')}>
            {categories.map((category) => (
              <div
                key={category}
                data-filter={category}
                className={styles.anchor}
                onBlur={(event) => {
                  if (
                    open === category &&
                    event.relatedTarget &&
                    !event.currentTarget.contains(event.relatedTarget) &&
                    (!event.relatedTarget.closest('[data-location-filters]') ||
                      event.relatedTarget.matches(':focus-visible'))
                  ) {
                    close()
                  }
                }}
              >
                <button
                  type="button"
                  aria-expanded={open === category}
                  onClick={(event) => {
                    if (open === category) {
                      close(true)
                      return
                    }
                    close()
                    trigger.current = event.currentTarget
                    setOpen(category)
                  }}
                >
                  {t(category)}
                  {open === category ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                </button>
                {/* Keep focus inside the panel while a pointer click moves from a label to its input. */}
                {open === category && (
                  <div
                    className={styles.panel}
                    ref={panel}
                    tabIndex={-1}
                    data-category={category}
                    role="group"
                    aria-label={t(category)}
                  >
                    <div className={styles.content}>
                      <header>{t(category)}</header>
                      {options(category)}
                      {category === 'ratings' && <p>{t('ratingHint')}</p>}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
