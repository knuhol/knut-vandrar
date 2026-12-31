'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations, useFormatter } from 'next-intl'
import { IconArrowRight } from '@tabler/icons-react'
import { HikeLiveBadge } from '../HikeLiveBadge/HikeLiveBadge'
import { typography } from '../../typography'
import type { OngoingFacts } from './ongoing'
import styles from './Hero.module.scss'
import nav from '@/components/Navigation/Navigation.module.scss'
import { ButtonLink } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { useHikeActivity } from '@/components/HikeActivity'
import { Link } from '@/i18n/navigation'
import type { Locale } from '@/i18n/routing'

function useRoute(facts?: OngoingFacts) {
  const t = useTranslations('Site')
  const format = useFormatter()
  if (!facts) {
    return {}
  }
  const { loop, sweden, start } = facts
  const distance = facts.distance
    ? t('distance', { value: format.number(facts.distance, { maximumFractionDigits: 0 }) })
    : undefined
  const shortRoute = start
    ? t(loop ? 'homepage.route.loopFrom' : 'homepage.route.start', { start })
    : undefined
  let route = shortRoute
  if (loop && start && distance) {
    route = t(sweden ? 'homepage.route.loopSweden' : 'homepage.route.loopFromDistance', {
      start,
      distance,
    })
  } else if (start && distance) {
    route = t('homepage.route.routeFrom', { start, distance })
  } else if (distance) {
    route = t(loop ? 'homepage.route.loopDistance' : 'homepage.route.distance', { distance })
  }

  const mobile = shortRoute ?? route

  return {
    intro: route ? t('homepage.hikeIntroTemplate', { route }) : t('homepage.fallbackIntro'),
    mobile: mobile
      ? t('homepage.hikeMobileTemplate', { shortRoute: mobile })
      : t('homepage.fallbackMobile'),
  }
}

export function Introduction({ facts }: { facts?: OngoingFacts }) {
  const locale = useLocale() as Locale
  const t = useTranslations('Site.homepage')
  const activity = useHikeActivity()
  const matching = activity?.slug === facts?.slug ? activity : undefined
  const waiting = matching?.awaitingDeparture ?? facts?.awaiting
  const live = !waiting && matching?.sending
  const { intro, mobile } = useRoute(facts)
  const display = (text: string) => typography(locale, text)
  let heading: ReactNode = display(t('greeting'))
  if (facts) {
    const { place, kind } = facts
    if (waiting) {
      heading = display(t('awaitingDeparture'))
    } else if (place && (kind === 'trail' || kind === 'area')) {
      heading = t.rich(kind === 'trail' ? 'trailHeading' : 'areaHeading', {
        place,
        name: (text) => <span>{text}</span>,
      })
    } else {
      heading = place ? <span>{place}</span> : display(t('fallbackHeading'))
    }
  }
  const trackingAction = live ? 'hero_live' : 'hero_route'
  const trackingLabel = live ? 'liveCTA' : 'pausedCTA'
  const about = (
    <Link
      data-link-kind="about"
      data-home-action="hero_about"
      className={styles.about}
      href="/about"
    >
      <span>{display(t('about'))}</span>
      <IconArrowRight aria-hidden size={21} />
    </Link>
  )
  function lead(text: string) {
    if (!facts) {
      return display(text)
    }
    if (waiting) {
      return display(t('fallbackIntro'))
    }

    return (
      <>
        {(['liveTail', 'pausedTail'] as const).map((key) => (
          <span key={key} aria-hidden={(key === 'liveTail') !== Boolean(live)}>
            {display(text + ' ' + t(key))}
          </span>
        ))}
      </>
    )
  }

  return (
    <>
      <div className={styles.greeting}>
        {facts && !waiting && (
          <div className={styles.status}>
            {live ? (
              <HikeLiveBadge slug={facts.slug} appearance="inverted" showDeparture={false} />
            ) : (
              <span aria-hidden="true" className={nav.indicator}>
                <span className={nav.dot} />
              </span>
            )}
            <span>{display(t('onTrail'))}</span>
          </div>
        )}
        <Heading>{heading}</Heading>
        {!facts && about}
      </div>
      <p className={styles.lead}>
        <span className={styles.short}>{lead(mobile ?? t('hero'))}</span>
        <span className={styles.standard}>{lead(intro ?? t('hero'))}</span>
        <span className={styles.wide}>{lead(intro ?? t('wide'))}</span>
      </p>
      <div className={styles.actions}>
        {facts ? (
          <>
            <ButtonLink
              data-home-action={waiting ? 'hero_departure' : trackingAction}
              locale={facts.hikeLocale === locale ? undefined : facts.hikeLocale}
              href={{ pathname: '/hikes/[slug]', params: { slug: facts.slug }, hash: 'map' }}
            >
              {t(waiting ? 'mapFallback' : trackingLabel)}
            </ButtonLink>
            {about}
          </>
        ) : (
          <>
            <ButtonLink data-home-action="hero_hikes" href="/hikes">
              <span className={styles.short}>{display(t('exploreMobile'))}</span>
              <span className={styles.long}>{display(t('explore'))}</span>
            </ButtonLink>
            <ButtonLink
              data-home-action="hero_planning"
              variant="creamOutline"
              href={{ pathname: '/', hash: 'plan' }}
            >
              {display(t('planCTA'))}
            </ButtonLink>
          </>
        )}
      </div>
    </>
  )
}
