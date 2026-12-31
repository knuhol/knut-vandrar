'use client'

import { useId, useRef } from 'react'
import { useTranslations } from 'next-intl'

import { Heading } from '../Heading/Heading'
import { MediaControl } from '../MediaModal/MediaControl/MediaControl'
import styles from './KeyboardShortcuts.module.scss'

import {
  setCharacterShortcutsEnabled,
  useCharacterShortcutsEnabled,
} from '@/navigation/shortcutPreferences'
import { useClickShortcut } from '@/navigation/usePageShortcut'

export function KeyboardShortcuts() {
  const t = useTranslations('Site')
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const openButton = useClickShortcut<HTMLButtonElement>('?')
  const enabled = useCharacterShortcutsEnabled()
  const groups = [
    {
      title: t('keyboardShortcuts.site'),
      entries: [
        ['?', t('keyboardShortcuts.title')],
        ['L', t('keyboardShortcuts.nextLanguage')],
      ],
    },
    {
      title: t('home'),
      entries: [
        ['A', t('aboutMe')],
        ['H', t('hikes')],
      ],
    },
    {
      title: t('keyboardShortcuts.hike'),
      entries: [
        ['←', t('previousHike')],
        ['→', t('nextHike')],
        ['P', t('keyboardShortcuts.photos')],
        ['M', t('map.open')],
        ['C', t('keyboardShortcuts.chapters')],
      ],
    },
    {
      title: t('gallery.title'),
      entries: [
        ['←', t('gallery.previous')],
        ['→', t('gallery.next')],
        ['Home', t('keyboardShortcuts.firstPhoto')],
        ['End', t('keyboardShortcuts.lastPhoto')],
        ['Esc', t('gallery.close')],
      ],
    },
    {
      title: t('keyboardShortcuts.map'),
      entries: [
        ['↑ ↓ ← →', t('keyboardShortcuts.panMap')],
        ['+', t('map.zoomIn')],
        ['−', t('map.zoomOut')],
        ['0', t('map.showWholeTrail')],
        ['Esc', t('map.close')],
      ],
    },
  ]

  return (
    <>
      <button
        ref={openButton}
        type="button"
        aria-haspopup="dialog"
        className={styles.trigger}
        data-home-action="footer_shortcuts"
        onClick={() => {
          if (dialog.current && !dialog.current.open) {
            dialog.current.showModal()
          }
        }}
      >
        {t('keyboardShortcuts.title')}
      </button>
      <dialog ref={dialog} aria-labelledby={titleId} className={styles.dialog}>
        <div className={styles.header}>
          <Heading as="h2" variant="subsection" id={titleId} tone="brand">
            {t('keyboardShortcuts.title')}
          </Heading>
          <MediaControl
            action="close"
            size="compact"
            label={t('keyboardShortcuts.close')}
            onClick={() => {
              dialog.current?.close()
            }}
          />
        </div>
        <label className={styles.preference}>
          <input
            type="checkbox"
            className={styles.toggle}
            checked={enabled}
            onChange={(event) => {
              setCharacterShortcutsEnabled(event.currentTarget.checked)
            }}
          />
          {t('keyboardShortcuts.enable')}
        </label>
        <div className={styles.groups}>
          {groups.map(({ title, entries }) => (
            <section key={title}>
              <Heading as="h3" variant="label" tone="brand">
                {title}
              </Heading>
              <dl className={styles.commands}>
                {entries.map(([key, label]) => (
                  <div key={key} className={styles.entry}>
                    <dt>{label}</dt>
                    <dd className={styles.keyCell}>
                      <kbd className={styles.key}>{key}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </dialog>
    </>
  )
}
