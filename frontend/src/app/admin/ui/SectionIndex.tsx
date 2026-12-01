import { Pencil } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'

import type { SectionGroups } from '@/admin/editorStructure'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

export function SectionIndex({
  groups,
  expandedId,
  follow,
}: {
  groups: SectionGroups
  expandedId: string | null
  follow: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const count = groups.reduce((total, group) => total + group.sections.length, 0)
  return (
    <Box
      component="nav"
      aria-label={messages.editor.sections}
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
        p: 1,
      }}
    >
      <Typography
        variant="listingName"
        sx={{ display: { xs: 'none', md: 'block' }, px: 1, mb: 0.5 }}
      >
        {messages.editor.sections}
      </Typography>
      <Button
        aria-expanded={open}
        aria-controls="editor-index-links"
        onClick={() => {
          setOpen(!open)
        }}
        sx={{ display: { md: 'none' }, minHeight: 'var(--admin-touch-target)' }}
      >
        {messages.editor.sections} {open ? '▴' : '▾'}
      </Button>
      <Stack
        id="editor-index-links"
        sx={{
          position: { xs: 'absolute', md: 'static' },
          top: '100%',
          insetInline: 0,
          bgcolor: 'background.paper',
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
                      component="a"
                      data-section-link
                      href={'#' + section.id}
                      aria-label={section.title + ' — ' + description}
                      aria-current={expandedId === section.id ? 'location' : undefined}
                      onClick={(event) => {
                        if (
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
                        color: 'text.primary',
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
                        sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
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
                          color={adminColor('persistence', 'unsaved')}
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
                          bgcolor: color,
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
