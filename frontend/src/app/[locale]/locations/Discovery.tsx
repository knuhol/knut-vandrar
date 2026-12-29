'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { LocationCollectionMap, type CollectionLocation } from './LocationMap'
import { Filters, Exclusion, useFilterLabels, type Criteria } from './Filters'
import { CardViewSelector } from './CardViewSelector'
import { useCardView } from './useCardView'
import styles from './Locations.module.scss'
import { Heading } from '@/components/Heading/Heading'
import { LocationCard } from '@/components/LocationCard/LocationCard'
import { Container } from '@/components/Container/Container'
import { useHikeSelection } from '@/components/HikeCard/HikeSelection'
import grid from '@/components/HikeCard/HikeCard.module.scss'
import { motionDuration } from '@/navigation/motion'
import type { Destination } from '@/api/locations'

type Result = { id: string; failures: Destination['failures'] }

type Matches = {
  criteria: Criteria
  excluded: Map<string, Result['failures']>
}

function sameCriteria(a: Criteria, b: Criteria) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => {
      const left = a[key] ?? []
      const right = b[key] ?? []

      return left.length === right.length && left.every((value) => right.includes(value))
    })
  )
}

export function Discovery({
  items,
  children,
}: {
  items: CollectionLocation[]
  children: ReactNode
}) {
  const locale = useLocale()
  const t = useTranslations('Site.locations')
  const labels = useFilterLabels()
  const [criteria, setCriteria] = useState<Criteria>({})
  const [result, setResult] = useState<Matches>({ criteria: {}, excluded: new Map() })
  const [leaving, setLeaving] = useState(new Map<string, Matches>())
  const [error, setError] = useState(false)
  const [filterPopup, setFilterPopup] = useState(false)
  const [mapPopup, setMapPopup] = useState(false)
  const [mapMoving, setMapMoving] = useState(false)
  const pending = !sameCriteria(criteria, result.criteria)
  const collection = useRef<HTMLElement>(null)
  const cards = useRef<HTMLDivElement>(null)
  const popupOpen = filterPopup || mapPopup
  const cardView = useCardView(
    collection,
    cards,
    items.length > 0,
    pending || popupOpen || mapMoving,
  )
  const previous = useRef(
    new Map<string, { bounds: DOMRect; progress: string; excluded: boolean }>(),
  )
  const { id: selected, select } = useHikeSelection()
  useEffect(() => {
    if (selected && result.excluded.has(selected)) {
      select(null)
    }
  }, [selected, select, result])
  useLayoutEffect(() => {
    if (!pending) {
      return
    }
    const controller = new AbortController()
    async function match() {
      try {
        const query = new URLSearchParams({ locale })
        for (const [key, values] of Object.entries(criteria)) {
          for (const value of values ?? []) {
            query.append(key, value)
          }
        }
        const excluded = new Map<string, Result['failures']>()
        if (Object.keys(criteria).length > 0) {
          const response = await fetch(`/locationMatches.json?${query}`, {
            signal: controller.signal,
          })
          if (!response.ok) {
            throw new Error('Filter request failed')
          }
          const failures = (await response.json()) as Result[]
          for (const entry of failures) {
            excluded.set(entry.id, entry.failures)
          }
        }
        if (controller.signal.aborted) {
          return
        }
        // Capture the current positions, including any interrupted movement.
        const grid = cards.current
        if (grid && motionDuration(grid)) {
          for (const card of grid.querySelectorAll<HTMLElement>(':scope > [data-location-id]')) {
            previous.current.set(card.dataset.locationId ?? '', {
              bounds: card.getBoundingClientRect(),
              excluded: card.ariaDisabled === 'true',
              progress: getComputedStyle(card).getPropertyValue('--location-exclusion') || '0',
            })
          }
        }
        // A second response can arrive while a different card is still fading.
        const returning = [...result.excluded.keys()].filter((id) => !excluded.has(id))
        if (previous.current.size > 0 && returning.length > 0) {
          setLeaving((current) => {
            const next = new Map(current)
            for (const id of returning) {
              next.set(id, result)
            }

            return next
          })
        }
        setResult({ criteria, excluded })
      } catch {
        if (!controller.signal.aborted) {
          setCriteria(result.criteria)
          setError(true)
        }
      }
    }
    const timer = window.setTimeout(() => void match(), Object.keys(criteria).length > 0 ? 150 : 0)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [criteria, locale, pending, result])

  useLayoutEffect(() => {
    const grid = cards.current
    if (!grid || previous.current.size === 0) {
      return
    }
    const duration = motionDuration(grid)
    const elements = grid.querySelectorAll<HTMLElement>(':scope > [data-location-id]')
    for (const card of elements) {
      card
        .getAnimations()
        .find((animation) => animation.id === 'reorder')
        ?.cancel()
    }
    for (const card of elements) {
      const first = previous.current.get(card.dataset.locationId ?? '')
      if (!first || !duration) {
        continue
      }
      const last = card.getBoundingClientRect()
      const x = first.bounds.left - last.left
      const y = first.bounds.top - last.top
      const timing = { duration, easing: 'ease-out' }
      if (x || y) {
        card.animate([{ translate: String(x) + 'px ' + String(y) + 'px' }, { translate: '0 0' }], {
          ...timing,
          id: 'reorder',
        })
      }
      const disabled = card.ariaDisabled === 'true'
      if (first.excluded !== disabled) {
        card
          .getAnimations()
          .find((animation) => animation.id === 'exclusion')
          ?.cancel()
        card.animate(
          [
            { '--location-exclusion': first.progress },
            { '--location-exclusion': disabled ? '1' : '0' },
          ],
          { ...timing, id: 'exclusion' },
        )
      }
    }
    previous.current.clear()
    if (leaving.size === 0) {
      return
    }
    let active = true
    const fades = grid
      .getAnimations({ subtree: true })
      .filter((animation) => animation.id === 'exclusion')
    void Promise.allSettled(fades.map((animation) => animation.finished)).finally(() => {
      if (active) {
        setLeaving(new Map())
      }
    })

    return () => {
      active = false
    }
  }, [result, leaving])
  const excluded = useMemo(() => new Set(result.excluded.keys()), [result])
  const ordered = items.toSorted(
    (a, b) => Number(excluded.has(a.location.id)) - Number(excluded.has(b.location.id)),
  )
  const heading = (
    <Heading as="h2" id="locations-heading" eyebrow={t('explore')}>
      {t('heading')}
    </Heading>
  )

  return (
    <>
      <LocationCollectionMap
        key={locale}
        items={items}
        excluded={excluded}
        onMovingChange={setMapMoving}
        onPopupChange={setMapPopup}
      />
      <div className={styles.body}>
        {children}
        <section
          id="locations"
          ref={collection}
          tabIndex={-1}
          aria-labelledby="locations-heading"
          className={`section-anchor-flush ${styles.collection}`}
        >
          <Container>
            {items.length > 0 ? (
              <Filters
                heading={heading}
                cardView={
                  <CardViewSelector
                    collection={collection}
                    cardView={cardView}
                    popupOpen={popupOpen}
                  />
                }
                labels={labels}
                criteria={criteria}
                onPopupChange={setFilterPopup}
                apply={(next) => {
                  setError(false)
                  setCriteria(next)
                }}
              />
            ) : (
              <>
                {heading}
                <p>{t('empty')}</p>
              </>
            )}
            {error && <p role="alert">{t('filterError')}</p>}
            <div
              ref={cards}
              className={grid.grid}
              aria-busy={pending}
              data-location-results=""
              data-card-view-automatic={cardView.mode === 'automatic' || undefined}
            >
              {ordered.map((item) => {
                const { id } = item.location
                // Keep the last explanation only while its card fades back in.
                const reasons = excluded.has(id) ? result : leaving.get(id)
                const failures = reasons?.excluded.get(id)

                return (
                  <LocationCard
                    key={id}
                    item={item}
                    body={cardView.body}
                    selected={selected === id}
                    excluded={excluded.has(id)}
                    exclusion={
                      reasons &&
                      failures && (
                        <Exclusion
                          labels={labels}
                          item={item}
                          failures={failures}
                          criteria={reasons.criteria}
                        />
                      )
                    }
                  />
                )
              })}
            </div>
          </Container>
        </section>
      </div>
    </>
  )
}
