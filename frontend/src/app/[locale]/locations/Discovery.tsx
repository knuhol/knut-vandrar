'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { LocationMap, type MappedLocation } from './LocationMap'
import { Filters, Exclusion, useFilterLabels, type Criteria } from './Filters'
import styles from './Locations.module.scss'
import { Heading } from '@/components/Heading/Heading'
import { LocationCard } from '@/components/LocationCard/LocationCard'
import { Container } from '@/components/Container/Container'
import { useHikeSelection } from '@/components/HikeCard/HikeSelection'
import { HikeSelectionFrame } from '@/components/HikeCard/HikeSelectionFrame'
import grid from '@/components/HikeCard/HikeCard.module.scss'
import type { Destination } from '@/api/locations'

type Result = { id: string; failures: Destination['failures'] }

export function Discovery({ items, children }: { items: MappedLocation[]; children: ReactNode }) {
  const locale = useLocale()
  const t = useTranslations('Site.locations')
  const labels = useFilterLabels()
  const [criteria, setCriteria] = useState<Criteria>({})
  const [result, setResult] = useState<{
    criteria: Criteria
    excluded: Map<string, Result['failures']>
  }>({ criteria: {}, excluded: new Map() })
  const [error, setError] = useState(false)
  const [pending, setPending] = useState(false)
  const request = useRef<AbortController | null>(null)
  const { id: selected, select } = useHikeSelection()
  useEffect(() => {
    if (selected && result.excluded.has(selected)) {
      select(null)
    }
  }, [selected, select, result])
  useEffect(() => () => request.current?.abort(), [])
  async function apply(next: Criteria) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setCriteria(next)
    setError(false)
    setPending(true)
    try {
      const query = new URLSearchParams({ locale })
      for (const [key, values] of Object.entries(next)) {
        for (const value of values ?? []) {
          query.append(key, value)
        }
      }
      const excluded = new Map<string, Result['failures']>()
      if (Object.keys(next).length > 0) {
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
      setResult({ criteria: next, excluded })
    } catch {
      if (!controller.signal.aborted) {
        setCriteria(result.criteria)
        setError(true)
      }
    } finally {
      if (!controller.signal.aborted) {
        setPending(false)
      }
    }
  }
  const excluded = useMemo(() => new Set(result.excluded.keys()), [result])
  const ordered = items.toSorted(
    (a, b) => Number(excluded.has(a.location.id)) - Number(excluded.has(b.location.id)),
  )

  return (
    <>
      <LocationMap items={items} excluded={excluded} />
      {children}
      <section
        id="locations"
        tabIndex={-1}
        aria-labelledby="locations-heading"
        className={styles.collection}
      >
        <Container>
          <Heading as="h2" id="locations-heading" eyebrow={t('explore')}>
            {t('heading')}
          </Heading>
          {items.length > 0 ? (
            <Filters labels={labels} criteria={criteria} apply={(next) => void apply(next)} />
          ) : (
            <p>{t('none')}</p>
          )}
          {error && <p role="alert">{t('filterError')}</p>}
          <div className={grid.grid} aria-busy={pending}>
            {ordered.map((item) => {
              const { id } = item.location
              const failures = result.excluded.get(id)

              return (
                <HikeSelectionFrame id={id} key={id} labelId={`selected-${id}`}>
                  <LocationCard
                    item={item}
                    describedBy={selected === id ? `selected-${id}` : undefined}
                    exclusion={
                      failures && (
                        <Exclusion
                          labels={labels}
                          item={item}
                          failures={failures}
                          criteria={result.criteria}
                        />
                      )
                    }
                  />
                </HikeSelectionFrame>
              )
            })}
          </div>
        </Container>
      </section>
    </>
  )
}
