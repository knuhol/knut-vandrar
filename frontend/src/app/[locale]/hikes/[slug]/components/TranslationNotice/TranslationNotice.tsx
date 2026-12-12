'use client'

import styles from './TranslationNotice.module.scss'
import { useEffect, useId, useRef, useState } from 'react'
import { IconArrowUpRight, IconChevronDown, IconInfoCircle } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'

import { Link } from '@/i18n/navigation'
import { PageKey, staticPages } from '@/content/staticPages'

export function TranslationNotice() {
  const locale = useLocale()
  const t = useTranslations('Site')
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
        {t('translationNoticeLabel')}
        <IconChevronDown className={styles.chevron} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className={styles.popover}>
        <div className={styles.panel}>
          <div className={styles.copy}>
            {t.has('translationNoticeTitle') ? (
              <>
                <p className={styles.title}>{t('translationNoticeTitle')}</p>
                <p className={styles.description}>{t('translationNoticeDescription')}</p>
              </>
            ) : (
              <p className={styles.title}>{t('translationNoticeDescription')}</p>
            )}
            {locale === 'cs' && (
              <p className={styles.description}>{t('translationTerminologyNote')}</p>
            )}
          </div>
          {locale === 'cs' && (
            <div className={styles.footer}>
              <Link
                href={staticPages[PageKey.CzechTranslationNotes].href}
                className={styles.feedback}
              >
                <span>{t('translationNotesLink')}</span>
                <IconArrowUpRight className={styles.externalIcon} aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
