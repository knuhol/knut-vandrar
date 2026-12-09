import { IconChevronDown, IconList, IconPencil } from '@tabler/icons-react'
import { memo, useEffect, useId, useRef, useState } from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'

import { compactSectionBarHeight, pixels, sideIndexLayout } from './adminFormLayout'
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

const readinessDot = {
  width: 7,
  height: 7,
  borderRadius: '50%',
  flexShrink: 0,
  outline: '1px solid transparent',
} as const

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
      sx={{
        gridArea: 'sections',
        alignSelf: 'stretch',
        position: 'sticky',
        zIndex: (theme) => theme.zIndex.appBar,
        top: 'var(--admin-editor-sticky-top, 0px)',
        bgcolor: 'background.default',
        borderBlockEnd: 1,
        borderColor: 'divider',
        [sideIndexLayout]: {
          alignSelf: 'start',
          top: 1,
          maxHeight: 'calc(100dvh - 16px)',
          overflowY: 'auto',
          pt: 1,
          bgcolor: 'background.paper',
          borderBlockEnd: 0,
        },
      }}
    >
      <Typography
        variant="listingName"
        sx={{ display: 'none', px: 1, mb: 0.5, [sideIndexLayout]: { display: 'block' } }}
      >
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
              <Box aria-hidden sx={{ ...readinessDot, bgcolor: readinessColor(active) }} />
            )}
            <IconChevronDown size={17} aria-hidden />
          </>
        }
        onClick={() => {
          setOpen(!open)
        }}
        variant="text"
        color="inherit"
        sx={{
          [sideIndexLayout]: { display: 'none' },
          width: '100%',
          height: compactSectionBarHeight,
          justifyContent: 'flex-start',
          borderRadius: 0,
          px: 2,
          '&[aria-expanded=true], &:focus-visible': { bgcolor: 'action.selected' },
          '&:focus-visible': { outlineOffset: 'calc(-1 * var(--admin-focus-width))' },
          '& .MuiButton-endIcon': {
            ml: 'auto',
            gap: 0.75,
            alignItems: 'center',
            '& svg:last-child': {
              transition: (theme) => theme.transitions.create('transform'),
              transform: open ? 'rotate(180deg)' : 'none',
            },
          },
        }}
      >
        <Typography noWrap component="span" variant="inherit">
          {active ? String(active.number) + '. ' + active.title : messages.editor.sections}
        </Typography>
      </Button>
      <Stack
        id={linksId}
        ref={list}
        sx={{
          position: 'absolute',
          top: '100%',
          insetInline: 0,
          bgcolor: 'background.default',
          borderBlockEnd: 1,
          borderColor: 'divider',
          boxShadow: 4,
          maxHeight: `min(65dvh, calc(100dvh - var(--admin-editor-sticky-top, 0px) - ${pixels(
            compactSectionBarHeight,
          )}))`,
          overflowY: 'auto',
          overscrollBehaviorY: 'contain',
          display: open ? 'flex' : 'none',
          [sideIndexLayout]: {
            position: 'static',
            boxShadow: 0,
            borderBlockEnd: 0,
            bgcolor: 'transparent',
            p: 0,
            maxHeight: 'none',
            overflowY: 'visible',
            display: 'flex',
          },
        }}
      >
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
              <Box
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
                sx={{
                  display: 'grid',
                  gridTemplateColumns: `${String(String(count).length + 0.5)}ch minmax(0, 1fr) ${section.dirty ? '14px ' : ''}7px`,
                  gap: 1,
                  alignItems: 'center',
                  color: disabled ? 'text.disabled' : 'text.primary',
                  pointerEvents: disabled ? 'none' : undefined,
                  textDecoration: 'none',
                  typography: 'listingRelationship',
                  minHeight: 'var(--admin-touch-target)',
                  [sideIndexLayout]: { minHeight: 32 },
                  px: 2,
                  py: 0.375,
                  '&[aria-current], &:focus-visible': { bgcolor: 'action.selected' },
                  '&:focus-visible': { outlineOffset: 'calc(-1 * var(--admin-focus-width))' },
                }}
              >
                <Box
                  component="span"
                  aria-hidden
                  sx={{
                    color: disabled ? 'inherit' : 'text.secondary',
                    fontVariantNumeric: 'tabular-nums',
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
                  sx={{
                    ...readinessDot,
                    bgcolor: disabled ? 'text.disabled' : readinessColor(section),
                  }}
                />
              </Box>
            </Tooltip>
          )
        })}
      </Stack>
    </Box>
  )
})
