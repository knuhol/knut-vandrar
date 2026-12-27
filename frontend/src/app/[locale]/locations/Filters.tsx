'use client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import {
  IconX,
  IconChevronDown,
  IconChevronUp,
  IconStar,
  IconStarFilled,
  IconStarHalfFilled,
} from '@tabler/icons-react'
import styles from './Filters.module.scss'
import type { Destination } from '@/api/locations'
import { water, nights, monthName, markings, type CardData } from '@/locations/presentation'
import { StarRating } from '@/components/StarRating/StarRating'
import { accommodationAppearance } from '@/icons/accommodation'
import { accommodationType } from '@/hiking/presentation'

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

function useLabels(countries: string[]) {
  const locale = useLocale()
  const t = useTranslations('Site')
  const regions = new Intl.DisplayNames(locale, { type: 'region' })
  const groups: Partial<Record<string, Record<string, string>>> = {
    waymarking: Object.fromEntries(waymarks.map((key) => [key, t(`locations.waymarking.${key}`)])),
    terrain: { lowland: t('locations.terrain.lowland'), mountain: t('locations.terrain.mountain') },
    kind: { trail: t('locationKind.trail'), area: t('locationKind.area') },
    country: Object.fromEntries(countries.map((code) => [code, regions.of(code) ?? code])),
    hiking_months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [index + 1, monthName(locale, index + 1)]),
    ),
    water_sources: Object.fromEntries(
      water.map((key) => [key, t(`practicalities.waterSources.${key}`)]),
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
    return `${t(`locations.${prefix}`)} ${(Number(value) / 2).toLocaleString(locale)} ★`
  }

  return { groups, rating, threshold }
}

function OptionIcon({ group, value }: { group: string; value: string }) {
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
  countries,
}: {
  item: CardData
  failures: NonNullable<Destination['failures']>
  criteria: Criteria
  countries: string[]
}) {
  const t = useTranslations('Site')
  const { groups, rating, threshold } = useLabels(countries)

  return (
    <div className={styles.exclusion}>
      <strong>{t('locations.excluded')}</strong>
      {failures.map(({ criterion, reason, missing }) => {
        const key = ratingKey(criterion)
        const score = criteria[key]?.at(0)
        const actual = item.location.ratings?.[criterion as (typeof scores)[number]]
        const values = missing?.length ? missing : (criteria[criterion] ?? [])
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
  const locale = useLocale()
  const operator = t(name.startsWith('max_') ? 'locations.maximum' : 'locations.minimum')

  return (
    <fieldset className={styles.rating}>
      <legend className="visually-hidden">
        {label} {operator}
      </legend>
      <span>
        {label}
        <small>
          {operator} {value === undefined ? '' : (Number(value) / 2).toLocaleString(locale)}
        </small>
      </span>
      <div className={styles.stars}>
        {[1, 2, 3, 4, 5].map((star) => {
          let Icon = IconStar
          if (Number(value) >= star * 2) {
            Icon = IconStarFilled
          } else if (Number(value) === star * 2 - 1) {
            Icon = IconStarHalfFilled
          }

          return (
            <span key={star}>
              <Icon size={24} aria-hidden="true" />
              {[star * 2 - 1, star * 2].map((half) => (
                <input
                  type="radio"
                  name={name}
                  key={half}
                  aria-label={t('starRating.score', { value: half / 2 })}
                  checked={value === String(half)}
                  onChange={() => {
                    change(String(half))
                  }}
                />
              ))}
            </span>
          )
        })}
        {['0', ''].map((key) => (
          <label key={key}>
            <input
              type="radio"
              name={name}
              checked={(value ?? '') === key}
              onChange={() => {
                change(key)
              }}
            />
            {key || t('locations.any')}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Filters({
  countries,
  criteria,
  apply,
}: {
  countries: string[]
  criteria: Criteria
  apply: (criteria: Criteria) => void
}) {
  const t = useTranslations('Site.locations')
  const site = useTranslations('Site')
  const locale = useLocale()
  const [expanded, setExpanded] = useState(false)
  const [open, setOpen] = useState<Category>()
  const [draft, setDraft] = useState(criteria)
  const { groups, rating, threshold } = useLabels(countries)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  const panel = useRef<HTMLDivElement>(null)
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
      const right = document.documentElement.clientWidth - 12 - element.offsetWidth
      element.style.left = String(Math.max(12, Math.min(x, right)) - x) + 'px'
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
  function close(restore = false) {
    if (!open) {
      return
    }
    setOpen(undefined)
    if (draft !== criteria) {
      apply(draft)
    }
    if (restore) {
      trigger.current?.focus({ preventScroll: true })
    }
  }
  useEffect(() => {
    if (!open) {
      return
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        close()
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)

    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
    }
  })
  function choices(key: string, title: string, single = false) {
    const active = draft[key] ?? (key === 'waymarking' ? waymarks : [])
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
                    checked={checked}
                    disabled={key === 'waymarking' && checked && active.length === 1}
                    onChange={() => {
                      let values = [value]
                      if (!single) {
                        values = checked ? active.filter((v) => v !== value) : [...active, value]
                      }
                      const next = { ...draft, [key]: values }
                      if (
                        !value ||
                        values.length === 0 ||
                        (key === 'waymarking' && values.length === waymarks.length)
                      ) {
                        delete next[key]
                      }
                      setDraft(next)
                    }}
                  />
                  <OptionIcon group={key} value={value} />
                  {key === 'hiking_months' ? monthName(locale, Number(value), 'short') : label}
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
            {choices('kind', t('kind'), true)}
            {countries.length > 1 && choices('country', site('countries'))}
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
              value={draft[key]?.[0]}
              change={(value) => {
                const next = { ...draft }
                if (value) {
                  next[key] = [value]
                } else {
                  delete next[key]
                }
                setDraft(next)
              }}
            />
          )
        })
    }
  }

  return (
    <div className={styles.filters} ref={root} role="group" aria-label={t('filters')}>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={expanded}
          onClick={() => {
            close()
            setExpanded(!expanded)
          }}
        >
          {t('filters')}
          {expanded ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
        </button>
        {Object.entries(criteria).flatMap(([key, values]) =>
          (values ?? []).map((value) => {
            const name = key.slice(4)
            const label = groups[key]?.[value] ?? `${rating(name)} ${threshold(name, value)}`

            return (
              <button
                key={key + value}
                type="button"
                className={styles.chip}
                aria-label={t('remove', { label })}
                onClick={() => {
                  const current = open ? draft : criteria
                  const next = {
                    ...current,
                    [key]: (current[key] ?? []).filter((v) => v !== value),
                  }
                  if (next[key]?.length === 0) {
                    delete next[key]
                  }
                  setOpen(undefined)
                  apply(next)
                }}
              >
                {label}
                <IconX size={15} />
              </button>
            )
          }),
        )}
        {Object.keys(criteria).length > 0 && (
          <button
            type="button"
            className={styles.clear}
            onClick={() => {
              setOpen(undefined)
              apply({})
            }}
          >
            {t('clear')}
          </button>
        )}
      </div>
      {expanded && (
        <div className={styles.row}>
          {categories.map((category) => (
            <div
              key={category}
              className={styles.anchor}
              onBlur={(event) => {
                if (
                  open === category &&
                  event.relatedTarget &&
                  !event.currentTarget.contains(event.relatedTarget) &&
                  (!root.current?.contains(event.relatedTarget) ||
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
                    close()
                    return
                  }
                  if (open) {
                    close()
                  } else {
                    setDraft(criteria)
                  }
                  trigger.current = event.currentTarget
                  setOpen(category)
                }}
              >
                {t(category)}
                {open === category ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
              </button>
              {open === category && (
                <div
                  className={styles.panel}
                  ref={panel}
                  data-category={category}
                  role="group"
                  aria-label={t(category)}
                >
                  <header>
                    {t(category)}
                    <button
                      type="button"
                      aria-label={site('keyboardShortcuts.close')}
                      onClick={() => {
                        close(true)
                      }}
                    >
                      <IconX size={18} />
                    </button>
                  </header>
                  {options(category)}
                  {category === 'ratings' && <p>{t('ratingHint')}</p>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
