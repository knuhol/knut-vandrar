import { IconChevronDown, IconList, IconPencil } from '@tabler/icons-react'
import { memo, useEffect, useId, useRef, useState } from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'
import styles from './SectionIndex.module.scss'

import {
  readinessBadgeTone,
  sectionReadinessBadges,
  type NumberedSection,
} from '@/admin/editorStructure'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

function readinessColor(section: NumberedSection) {
  const [progress, missingTranslations] = sectionReadinessBadges(section)
  return adminColor('readiness', readinessBadgeTone(missingTranslations ?? progress))
}

export const SectionIndex = memo(function SectionIndex({
  disableUnavailableLinks,
  sections,
  expandedId,
  follow,
}: {
  disableUnavailableLinks?: boolean
  sections: NumberedSection[]
  expandedId: string | null
  follow: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const linksId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const active = sections.find(({ id }) => id === expandedId)
  const count = sections.length
  useEffect(() => {
    if (!open || !toggle.current?.getClientRects().length) {
      return
    }
    const container = list.current
    const focused =
      container?.querySelector<HTMLElement>('[aria-current]') ??
      container?.querySelector<HTMLElement>('a[data-section-link]')
    focused?.focus({ preventScroll: true })
    if (focused && container) {
      const row = focused.getBoundingClientRect()
      const bounds = container.getBoundingClientRect()
      if (row.top < bounds.top || row.bottom > bounds.bottom) {
        container.scrollTop += row.top - bounds.top
      }
    }
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !list.current?.parentElement?.contains(event.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', dismiss)

    return () => {
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [open])

  return (
    <Box
      component="nav"
      data-section-index
      aria-label={messages.editor.sections}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          setOpen(false)
          toggle.current?.focus()
        }
      }}
      className={styles.index}
    >
      <Typography variant="listingName" className={styles.heading}>
        {messages.editor.sections}
      </Typography>
      <Button
        ref={toggle}
        aria-expanded={open}
        aria-controls={linksId}
        aria-label={
          active
            ? messages.editor.sections + ' · ' + String(active.number) + '. ' + active.title
            : undefined
        }
        aria-description={
          active
            ? sectionReadinessBadges(active)
                .map((badge) => messages.editor.readiness[badge])
                .join(' · ')
            : undefined
        }
        startIcon={<IconList size={17} aria-hidden />}
        endIcon={
          <>
            {active && (
              <Box
                aria-hidden
                className={styles.activeDot}
                style={{ '--admin-readiness-color': readinessColor(active) }}
              />
            )}
            <IconChevronDown size={17} aria-hidden />
          </>
        }
        onClick={() => {
          setOpen(!open)
        }}
        variant="text"
        color="inherit"
        className={styles.toggle}
        data-open={open || undefined}
      >
        <Typography noWrap component="span" variant="inherit">
          {active ? String(active.number) + '. ' + active.title : messages.editor.sections}
        </Typography>
      </Button>
      <Stack id={linksId} ref={list} className={styles.sections} data-open={open || undefined}>
        {sections.map((section) => {
          const disabled = disableUnavailableLinks && section.disabled
          const states = sectionReadinessBadges(section).map(
            (badge) => messages.editor.readiness[badge],
          )
          const description = [...states, section.dirty && messages.unsavedChanges, section.summary]
            .filter(Boolean)
            .join(' · ')

          return (
            <Tooltip
              key={section.id}
              describeChild
              title={section.title + ' · ' + description}
              placement="left"
            >
              <Typography
                variant="listingRelationship"
                component={disabled ? 'span' : 'a'}
                role={disabled ? 'link' : undefined}
                aria-disabled={disabled || undefined}
                data-section-link
                href={disabled ? undefined : '#' + section.id}
                data-admin-section-link
                aria-label={section.title + ' — ' + description}
                aria-current={!disabled && expandedId === section.id ? 'location' : undefined}
                onClick={(event: React.MouseEvent<HTMLElement>) => {
                  if (
                    !disabled &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey &&
                    event.button === 0
                  ) {
                    event.preventDefault()
                    if (window.location.hash !== '#' + section.id) {
                      window.history.pushState(window.history.state, '', '#' + section.id)
                    }
                    setOpen(false)
                    follow(section.id)
                  }
                }}
                className={styles.link}
                style={{ '--admin-index-number-width': String(String(count).length + 0.5) + 'ch' }}
                data-dirty={section.dirty || undefined}
              >
                <Box
                  component="span"
                  aria-hidden
                  className={styles.number}
                  style={{
                    '--admin-section-number-color': disabled
                      ? 'inherit'
                      : 'var(--mui-palette-text-secondary)',
                  }}
                >
                  {section.number}.
                </Box>
                <Typography noWrap component="span" variant="inherit">
                  {section.title}
                </Typography>
                {section.dirty && (
                  <IconPencil
                    aria-hidden
                    size={14}
                    color={disabled ? 'currentColor' : adminColor('persistence', 'unsaved')}
                  />
                )}
                <Box
                  aria-hidden
                  component="span"
                  className={styles.dot}
                  style={{
                    '--admin-readiness-color': disabled
                      ? 'var(--mui-palette-text-disabled)'
                      : readinessColor(section),
                  }}
                />
              </Typography>
            </Tooltip>
          )
        })}
      </Stack>
    </Box>
  )
})
