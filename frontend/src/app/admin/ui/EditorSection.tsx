'use client'

import { useId, useRef } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Chip, Typography } from '@mui/material'

import { HikeImportBadge } from './HikeImportBadge'
import { useEditorSections } from './EditorSections'
import { adminColor, readinessChipSx, unsavedSurface } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export function EditorSection({
  title,
  children,
  dirty = false,
  canFillFromImport = false,
  sectionId,
  summary,
  progress,
}: {
  title: string
  children: React.ReactNode
  dirty?: boolean
  canFillFromImport?: boolean
  sectionId?: string
  summary?: string
  progress?: 'ready' | 'incomplete' | 'optional'
}) {
  const sections = useEditorSections()
  const pendingFocus = useRef<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>(
    null,
  )
  const id = useId()
  const key = sectionId ?? id
  const expanded = sections.expandedId === key
  return (
    <Accordion
      id={sectionId}
      data-admin-section={sectionId ? true : undefined}
      expanded={expanded}
      data-unsaved={dirty || undefined}
      onChange={(_, next) => {
        sections.toggle(key, next)
      }}
      onInvalidCapture={(event) => {
        const input = event.target
        if (
          input instanceof HTMLInputElement ||
          input instanceof HTMLSelectElement ||
          input instanceof HTMLTextAreaElement
        ) {
          // Reading validity does not dispatch another invalid event, unlike
          // checkValidity (including selector implementations in test browsers).
          const firstInvalid = [...(input.form?.elements || [])].find(
            (element) =>
              (element instanceof HTMLInputElement ||
                element instanceof HTMLSelectElement ||
                element instanceof HTMLTextAreaElement) &&
              element.willValidate &&
              !element.validity.valid,
          )
          if (firstInvalid && firstInvalid !== input) {
            event.preventDefault()
            return
          }
        }
        const accepted = sections.claimInvalid(key)
        if (!accepted || !expanded) {
          event.preventDefault()
        }
        if (!accepted) {
          return
        }
        if (expanded) {
          queueMicrotask(() => {
            sections.finishValidation(key)
          })
          return
        }
        if (
          (input instanceof HTMLInputElement ||
            input instanceof HTMLSelectElement ||
            input instanceof HTMLTextAreaElement) &&
          !pendingFocus.current
        ) {
          pendingFocus.current = input
        }
      }}
      slotProps={{
        transition: {
          unmountOnExit: false,
          onEntered: () => {
            const input = pendingFocus.current
            pendingFocus.current = null
            sections.finishValidation(key)
            input?.focus()
            input?.reportValidity()
          },
        },
      }}
      sx={{
        minWidth: 0,
        counterIncrement: sections.numbered ? 'hike-section' : undefined,
        '&::before': { display: 'none' },
        bgcolor: dirty ? unsavedSurface : undefined,
        ...(dirty
          ? {
              '& .MuiFormLabel-root.Mui-error, & .MuiFormHelperText-root.Mui-error': {
                color: `color-mix(in srgb, ${adminColor('validation', 'error')} 70%, white)`,
              },
            }
          : {}),
      }}
    >
      <AccordionSummary
        sx={{
          '& .MuiAccordionSummary-content': { gap: 1, flexWrap: 'wrap', alignItems: 'center' },
        }}
        id={`${id}-heading`}
        aria-controls={`${id}-content`}
        aria-labelledby={
          canFillFromImport || sections.numbered
            ? `${id}-title${dirty ? ` ${id}-dirty` : ''}`
            : undefined
        }
        aria-describedby={
          [
            canFillFromImport ? `${id}-import` : '',
            sections.numbered && progress ? `${id}-progress` : '',
            sections.numbered && summary && !expanded ? `${id}-summary` : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
        expandIcon={<span aria-hidden="true">⌄</span>}
      >
        {sections.numbered && (
          <Typography
            component="span"
            color="text.secondary"
            aria-hidden="true"
            sx={{ '&::before': { content: 'counter(hike-section) "."' } }}
          />
        )}
        <Typography variant="h6" component="span" id={`${id}-title`}>
          {title}
        </Typography>
        {sections.numbered && progress && (
          <Chip
            id={`${id}-progress`}
            size="small"
            variant="outlined"
            sx={readinessChipSx(progress)}
            label={messages.hikeWorkflow[progress]}
          />
        )}
        {sections.numbered && summary && !expanded && (
          <Typography
            id={`${id}-summary`}
            variant="body2"
            component="span"
            color="text.secondary"
            sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
          >
            {summary}
          </Typography>
        )}
        {canFillFromImport && (
          <span id={`${id}-import`}>
            <HikeImportBadge />
          </span>
        )}
        {dirty && (
          <Chip
            id={`${id}-dirty`}
            size="small"
            sx={{ bgcolor: adminColor('persistence', 'unsaved'), color: 'common.black' }}
            label={messages.unsavedChanges}
          />
        )}
      </AccordionSummary>
      <AccordionDetails>{children}</AccordionDetails>
    </Accordion>
  )
}
