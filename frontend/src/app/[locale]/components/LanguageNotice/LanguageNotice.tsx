'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef } from 'react'

import styles from './LanguageNotice.module.scss'

import { Button } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { LANGUAGE_NOTICE_PARAMETER } from '@/i18n/languageNotice'

export function LanguageNotice() {
  const t = useTranslations('Site.missingHikeTranslation')
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      data-keyboard-focus-only=""
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={styles.dialog}
      onClose={() => {
        const url = new URL(window.location.href)
        url.searchParams.delete(LANGUAGE_NOTICE_PARAMETER)
        window.history.replaceState(null, '', url)
      }}
    >
      <Heading as="h2" variant="subsection" id={titleId} tone="brand">
        {t('title')}
      </Heading>
      <p id={descriptionId} className={styles.description}>
        {t('description')}
      </p>
      <form method="dialog" className={styles.action}>
        <Button type="submit" size="small">
          {t('close')}
        </Button>
      </form>
    </dialog>
  )
}
