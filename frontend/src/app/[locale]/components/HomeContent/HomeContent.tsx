import { Suspense } from 'react'
import { IconArrowRight, IconCalendar } from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'

import { typography } from '../../typography'
import { featureIcons } from '../Trail/FeatureIcons'
import { Trail } from '../Trail/Trail'
import { StoryPhoto } from './StoryPhoto'
import { TrailFooter } from './TrailFooter'
import { TrailWave } from './TrailWave'
import type { homeEditorial } from './content'
import styles from './HomeContent.module.scss'
import { LocationPhoto } from '@/components/LocationCard/LocationCard'
import { Heading } from '@/components/Heading/Heading'
import { Signature } from '@/components/Signature/Signature'
import { ButtonLink } from '@/components/Button/Button'
import type { Locale } from '@/i18n/routing'
import { hikePath, locationPath } from '@/seo/urls'
import { monthRange, type CardData } from '@/locations/presentation'

type Editorial = { locale: Locale; content: Awaited<ReturnType<typeof homeEditorial>> }
type Props = Editorial & { picks: CardData[] }

export function HomeContent({ locale, content, picks }: Props) {
  const t = useTranslations('Site.homepage')
  const site = useTranslations('Site')
  const format = useFormatter()
  const display = (text: string) => typography(locale, text)
  const arrow = <IconArrowRight className={styles.arrow} aria-hidden size={21} />

  return (
    <div className={styles.frame} data-trail="">
      <TrailWave />
      <Trail locale={locale} />
      <TrailFooter />
      {(['stories', 'learn', 'plan'] as const).map((section) => (
        <span
          className="visually-hidden"
          role="img"
          aria-label={t(`${section}.illustration`)}
          key={section}
        />
      ))}
      <div className={`${styles.scene} ${styles.storiesScene}`} data-trail-scene="">
        <section tabIndex={-1} id="stories" className={styles.stories}>
          <SectionIntro locale={locale} section="stories" tag={t('storiesTag')} />
          <Stories locale={locale} content={content} />
          <ButtonLink size="small" data-home-action="stories_all" href="/hikes">
            {display(t('stories.action'))}
          </ButtonLink>
        </section>
      </div>
      <div className={`${styles.scene} ${styles.noteScene}`} data-trail-scene="">
        <section id="learn" className={styles.learn}>
          <FieldNote locale={locale} content={content} />
        </section>
      </div>
      <div className={`${styles.scene} ${styles.planScene}`} data-trail-scene="">
        <section tabIndex={-1} id="plan" data-picks={picks.length} className={styles.plan}>
          <SectionIntro
            locale={locale}
            section="plan"
            tag={t(picks.length > 0 ? 'planTag' : 'emptyTag')}
          />
          {picks.length > 0 && (
            <div className={styles.pair}>
              {picks.map((item, featureIndex) => {
                const { location } = item
                const months = location.hiking_months

                return (
                  <Link
                    key={location.id}
                    className={styles.card}
                    href={locationPath(locale, location)}
                    data-home-action={'plan_pick_' + String(featureIndex + 1)}
                    data-link-kind="location"
                    data-home-image=""
                    prefetch={false}
                  >
                    <LocationPhoto item={item} loading="eager" />
                    <div className={styles.meta}>{site(`locationKind.${location.kind}`)}</div>
                    <Heading as="h3">
                      {location.name}
                      {arrow}
                    </Heading>
                    {months && months.length > 0 && (
                      <span>
                        <IconCalendar aria-hidden size="1.14em" />
                        <span className="visually-hidden">{site('locations.onFoot')}</span>
                        {months.length === 12
                          ? site('locations.yearRound')
                          : monthRange(format, months)}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          )}
          <ButtonLink size="small" data-home-action="plan_all" href="/locations">
            {display(t('plan.action'))}
          </ButtonLink>
        </section>
      </div>
    </div>
  )
}

function SectionIntro({
  section,
  tag,
  locale,
}: {
  section: keyof typeof featureIcons
  tag: string
  locale: Locale
}) {
  const t = useTranslations('Site.homepage')
  const display = (text: string) => typography(locale, text)

  return (
    <>
      <Heading as="h2" tone="brand" eyebrow={display(tag)}>
        {display(t(`${section}.heading`))}
      </Heading>
      <ul className={styles.tools}>
        {featureIcons[section].map((icon, featureIndex) => (
          <li key={featureIndex}>
            {icon}
            {display(t(`${section}.features.${String(featureIndex)}`))}
          </li>
        ))}
      </ul>
      {section !== 'learn' &&
        t(`${section}.intro`)
          .split('\n\n')
          .map((paragraph) => <p key={paragraph}>{display(paragraph)}</p>)}
    </>
  )
}

function Stories({ locale, content }: Editorial) {
  const { rows } = content
  const display = (text: string) => typography(locale, text)
  const arrow = <IconArrowRight className={styles.arrow} aria-hidden size={21} />

  return (
    rows.length > 0 && (
      <div className={styles.list}>
        {rows.map(({ slug, title, place, details, image, index: position }) => (
          <Link
            key={slug}
            href={hikePath(locale, slug)}
            prefetch={false}
            data-home-action={'story_' + String(position + 1)}
            data-link-kind="story"
            className={styles.story}
          >
            <span className={styles.shot} data-home-image="">
              <Suspense fallback={<span hidden data-home-pending="" />}>
                <StoryThumbnail image={image} />
              </Suspense>
            </span>
            <div>
              <div className={styles.meta}>
                {place}
                <span> / </span>
                {details.replaceAll(' ', '\u{A0}')}
              </div>
              <Heading as="h3">{display(title)}</Heading>
            </div>
            {arrow}
          </Link>
        ))}
      </div>
    )
  )
}
async function StoryThumbnail({ image }: { image: Editorial['content']['rows'][number]['image'] }) {
  const photo = await image

  if (!photo) {
    return null
  }

  return (
    <StoryPhoto
      image={{
        width: photo.width,
        height: photo.height,
        thumbnail_url: photo.thumbnail_url,
        sources: photo.sources,
        alt: photo.alt,
      }}
    />
  )
}

function FieldNote({ locale, content }: Editorial) {
  const { index, note } = content
  const t = useTranslations('Site.homepage')
  const display = (text: string) => typography(locale, text)

  return (
    <>
      <SectionIntro
        locale={locale}
        section="learn"
        tag={t('learnTag') + (note ? '   /   ' + note.place : '')}
      />
      <span hidden data-note={index} />
      {note && (
        <div>
          <Heading as="h3">{display(note.title)}</Heading>
          <blockquote>
            <span aria-hidden="true">{{ en: '“', cs: '„', sv: '”' }[locale]}</span>
            {display(note.quote)}
          </blockquote>
          <div className={styles.signed}>
            <ButtonLink
              size="small"
              data-home-action="field_note"
              href={{ pathname: '/hikes/[slug]', params: { slug: note.slug } }}
              prefetch={false}
            >
              {display(t('learn.action'))}
            </ButtonLink>
            <span>
              <Signature variant="firstName" />
            </span>
          </div>
        </div>
      )}
    </>
  )
}
