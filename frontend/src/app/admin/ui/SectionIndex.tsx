import { ChevronDown, List, Pencil } from 'lucide-react'
import { Fragment, useId, useRef, useState } from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'

import type { SectionGroups } from '@/admin/editorStructure'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

export function SectionIndex({
  disableUnavailableLinks,
  groups,
  expandedId,
  follow,
}: {
  disableUnavailableLinks?: boolean
  groups: SectionGroups
  expandedId: string | null
  follow: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const linksId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const count = groups.reduce((total, group) => total + group.sections.length, 0)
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
        alignSelf: { xs: 'stretch', md: 'start' },
        position: 'sticky',
        zIndex: (theme) => theme.zIndex.appBar,
        top: { xs: 'env(safe-area-inset-top)', md: 1 },
        maxHeight: { md: 'calc(100dvh - 16px)' },
        overflowY: { xs: 'visible', md: 'auto' },
        bgcolor: 'background.paper',
        borderRadius: 1,
        p: { xs: 0.5, md: 1 },
        boxShadow: { xs: 1, md: 0 },
      }}
    >
      <Typography
        variant="listingName"
        sx={{ display: { xs: 'none', md: 'block' }, px: 1, mb: 0.5 }}
      >
        {messages.editor.sections}
      </Typography>
      <Button
        ref={toggle}
        aria-expanded={open}
        aria-controls={linksId}
        startIcon={<List size={17} aria-hidden />}
        endIcon={<ChevronDown size={17} aria-hidden />}
        onClick={() => {
          setOpen(!open)
        }}
        variant="text"
        color="inherit"
        sx={{
          display: { md: 'none' },
          minHeight: 'var(--admin-touch-target)',
          width: '100%',
          justifyContent: 'flex-start',
          textTransform: 'none',
          typography: 'listingRelationship',
          '& .MuiButton-endIcon': {
            ml: 'auto',
            transition: (theme) => theme.transitions.create('transform'),
            transform: open ? 'rotate(180deg)' : 'none',
          },
        }}
      >
        {messages.editor.sections}
      </Button>
      <Stack
        id={linksId}
        sx={{
          position: { xs: 'absolute', md: 'static' },
          top: '100%',
          insetInline: 0,
          bgcolor: 'background.paper',
          boxShadow: { xs: 4, md: 0 },
          borderRadius: 1,
          maxHeight: { xs: '65dvh', md: 'none' },
          overflowY: { xs: 'auto', md: 'visible' },
          display: { xs: open ? 'flex' : 'none', md: 'flex' },
        }}
      >
        {groups.map(({ label: group, sections: members }) => {
          return (
            <Fragment key={group}>
              <Typography
                component="h3"
                variant="listingMetadata"
                color="text.secondary"
                sx={{ px: 1, pt: 1, pb: 0.75, fontWeight: 500 }}
              >
                {messages.editor[group]}
              </Typography>
              {members.map((section) => {
                const disabled = disableUnavailableLinks && section.disabled
                const state = messages.editor.readiness[section.progress]
                const description = [
                  state,
                  section.dirty && messages.unsavedChanges,
                  section.summary,
                ]
                  .filter(Boolean)
                  .join(' · ')
                const color = adminColor(
                  'readiness',
                  section.progress === 'action' || section.progress === 'unknown'
                    ? 'optional'
                    : section.progress,
                )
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
                        minHeight: { xs: 'var(--admin-touch-target)', md: 32 },
                        px: 1,
                        py: 0.375,
                        borderRadius: 1,
                        '&[aria-current]': { bgcolor: 'action.selected' },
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
                        <Pencil
                          aria-hidden
                          size={14}
                          color={disabled ? 'currentColor' : adminColor('persistence', 'unsaved')}
                        />
                      )}
                      <Box
                        aria-hidden
                        component="span"
                        sx={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          flexShrink: 0,
                          bgcolor: disabled ? 'text.disabled' : color,
                          outline: '1px solid transparent',
                        }}
                      />
                    </Box>
                  </Tooltip>
                )
              })}
            </Fragment>
          )
        })}
      </Stack>
    </Box>
  )
}
