'use client'
import { useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { IconArrowRight, IconArrowDown } from '@tabler/icons-react'
import styles from './Author.module.scss'
import { AuthorSignOff } from '@/components/Signature/AuthorSignOff'
import { ButtonLink } from '@/components/Button/Button'
import { Signature } from '@/components/Signature/Signature'
import { Heading } from '@/components/Heading/Heading'
import { Container } from '@/components/Container/Container'
import { CollageArtwork } from '@/components/CollageHero/CollageArtwork'
import collage from '@/components/CollageHero/CollageHero.module.scss'
import { authorPortrait } from '@/config/authorPortrait'
import { Link } from '@/i18n/navigation'
import { prefetchAuthorPortrait } from '@/navigation/prefetchAuthorPortrait'

function useTextBounds(copy: string) {
  const paragraph = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const element = paragraph.current
    const parent = element?.parentElement
    if (!element || !parent) {
      return
    }
    const signature = parent.querySelector('[data-sign-off] > :last-child')
    const range = document.createRange()
    range.selectNodeContents(element)
    function measure() {
      if (!element || !parent) {
        return
      }
      const lines = [...range.getClientRects()]
      const bounds = element.getBoundingClientRect()
      const right = Math.max(...lines.map((rect) => rect.right)) - bounds.left
      parent.style.setProperty('--text-end', `${String(Math.ceil(right))}px`)
      if (signature) {
        const remaining = bounds.right - (lines.at(-1)?.right ?? bounds.right)
        parent.toggleAttribute(
          'data-fit',
          remaining >= signature.getBoundingClientRect().width + 16,
        )
      }
      const action = parent.querySelector('a[data-link-kind="button"]')
      parent.toggleAttribute(
        'data-room',
        right >= (action?.getBoundingClientRect().width ?? 0) + 92,
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (signature) {
      observer.observe(signature)
    }
    const button = parent.querySelector('a[data-link-kind="button"]')
    if (button) {
      observer.observe(button)
    }
    void document.fonts.ready.then(measure)

    return () => {
      observer.disconnect()
    }
  }, [copy])

  return paragraph
}

function AuthorPortraitLink({ label, size }: { label: string; size: number }) {
  return (
    <Link
      href="/about"
      aria-label={label}
      data-link-kind="portrait"
      onPointerEnter={prefetchAuthorPortrait}
      onFocus={prefetchAuthorPortrait}
      className={styles.portraitLink}
    >
      <Image
        className={styles.portrait}
        src={authorPortrait.src}
        width={size}
        height={size}
        alt=""
      />
      <IconArrowRight size={21} aria-hidden="true" />
    </Link>
  )
}

export function OverviewAuthor() {
  const t = useTranslations('Site.locations')
  const site = useTranslations('Site')
  const text = useTextBounds(t('authorText'))

  return (
    <div className={styles.overviewAuthor}>
      <Container>
        <section className={`${collage.promotion} ${styles.light}`} data-tone="light">
          <CollageArtwork tone="light" />
          <div className={styles.identity}>
            <AuthorPortraitLink label={site('aboutAuthor')} size={136} />
          </div>
          <Heading as="h2" tone="brand">
            {t('authorHeading')}
          </Heading>
          <p ref={text}>{t('authorText')}</p>
          <div className={styles.signOff} data-sign-off="">
            <div className={styles.action}>
              <ButtonLink href="/about">
                {t('moreAbout')}
                <IconArrowRight size={18} aria-hidden="true" />
              </ButtonLink>
            </div>
            <div className={styles.signature}>
              <Signature variant="firstName" />
            </div>
          </div>
        </section>
      </Container>
    </div>
  )
}

export function Experience({
  statement,
  slug,
  associated,
}: {
  statement: string
  slug: string
  associated: boolean
}) {
  const t = useTranslations('Site')
  const text = useTextBounds(statement)

  return (
    <div className={styles.experience}>
      <CollageArtwork tone="green" />
      <div className={styles.identity}>
        <AuthorPortraitLink label={t('aboutAuthor')} size={64} />
        <div className={styles.mobileSignature}>
          <Signature variant="firstName" />
        </div>
      </div>
      <p ref={text}>{statement}</p>
      <div className={styles.signature}>
        <Signature variant="firstName" />
      </div>
      {associated && (
        <div className={styles.action}>
          <ButtonLink
            size="extraSmall"
            variant="beigeOutline"
            href={{ pathname: '/locations/[slug]', params: { slug }, hash: 'associated-hikes' }}
          >
            {t('locations.moreHikes')}
            <IconArrowDown size={18} aria-hidden="true" />
          </ButtonLink>
        </div>
      )}
    </div>
  )
}

export function Introduction() {
  const t = useTranslations('Site.locations')
  const text = useTextBounds(t('intro'))

  return (
    <div className={styles.intro}>
      <p ref={text}>{t('intro')}</p>
      <div className={styles.signOff} data-sign-off="">
        <AuthorSignOff />
      </div>
    </div>
  )
}
