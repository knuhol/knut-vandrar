'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { IconChevronDown, IconInfoCircle } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'

import styles from './TranslationNotice.module.scss'
import { Link } from '@/i18n/navigation'
import { PageKey, staticPages } from '@/content/staticPages'

export function TranslationNotice({
  articleSourceLocale,
}: {
  articleSourceLocale?: string | null
}) {
  const locale = useLocale()
  const t = useTranslations('Site')
  const notesPath = staticPages[PageKey.CzechTranslationNotes].href
  const legacy = locale === 'sv' && articleSourceLocale === 'en'
  const unverified = locale !== 'cs' && articleSourceLocale !== 'cs' && !legacy
  let label = t('translationNoticeLabel')
  if (legacy) {
    label = t('legacyTranslationNoticeLabel')
  } else if (unverified) {
    label = t('unverifiedTranslationNoticeLabel')
  }
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }

    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) {
        setOpen(false)
      }
    }

    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)

    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div
      ref={ref}
      className={styles.notice}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          setOpen(true)
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setOpen(false)
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false)
        }
      }}
    >
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((value) => !value)
        }}
      >
        <IconInfoCircle className={styles.icon} aria-hidden="true" />
        {label}
        <IconChevronDown className={styles.chevron} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className={styles.popover}>
        <div className={styles.panel}>
          <div className={styles.copy}>
            <p className={styles.description}>
              {locale === 'cs'
                ? t.rich('translationNoticeDescription', {
                    link: (children) => (
                      <Link
                        href={staticPages[PageKey.CzechTranslationNotes].href}
                        className={styles.notesLink}
                      >
                        {children}
                      </Link>
                    ),
                  })
                : !unverified &&
                  t(legacy ? 'legacyTranslationNoticeDescription' : 'translationNoticeDescription')}
              {unverified &&
                t.rich('unverifiedTranslationNoticeDescription', {
                  link: (children) => (
                    <Link href={notesPath} className={styles.notesLink}>
                      {children}
                    </Link>
                  ),
                })}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
