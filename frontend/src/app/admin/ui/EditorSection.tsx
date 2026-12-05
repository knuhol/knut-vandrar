'use client'

import { createContext, useEffect, useId } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Chip, Typography } from '@mui/material'

import {
  editorSectionInset,
  mobileEditorInset,
  pixels,
  stickySectionsScrollMargin,
} from './adminFormLayout'
import { UnsavedBadge } from './UnsavedBadge'
import { useEditorSections } from './EditorSections'
import type { Readiness } from '@/admin/editorStructure'
import { adminColor, readinessChipSx, unsavedSurface } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export const EditorSectionOpen = createContext(true)

export function EditorSection({
  title: fallbackTitle,
  children,
  disabled: detailDisabled,
  dirty,
  nestedDirty,
  canFillFromImport = false,
  validationError = false,
  sectionId,
  summary: detailSummary,
  progress: detailProgress,
  status,
  expansion,
}: {
  title: string
  disabled?: boolean
  children?: React.ReactNode
  nestedDirty?: boolean
  dirty?: boolean
  canFillFromImport?: boolean
  validationError?: boolean
  sectionId?: string
  summary?: string
  progress?: Readiness
  status?: React.ReactNode
  expansion?: { open: boolean; change: (open: boolean) => void }
}) {
  const sections = useEditorSections()
  const id = useId()
  const key = sectionId ?? id
  const definition = sections.structure?.find((section) => section.id === sectionId)
  const title = definition?.title ?? fallbackTitle
  const report = sections.report
  const indexed = Boolean(definition)
  useEffect(() => {
    if (indexed && sectionId) {
      report(sectionId, {
        dirty: Boolean(dirty || nestedDirty),
        ...(detailProgress && { progress: detailProgress }),
        ...(detailSummary && { summary: detailSummary }),
        ...(detailDisabled && { disabled: detailDisabled }),
      })
    }
  }, [
    dirty,
    nestedDirty,
    indexed,
    sectionId,
    detailProgress,
    detailSummary,
    detailDisabled,
    report,
  ])
  const disabled = detailDisabled ?? definition?.disabled
  const progress = detailProgress ?? definition?.progress
  const summary = detailSummary ?? definition?.summary
  const expanded = !disabled && (expansion?.open ?? sections.isExpanded(key))
  const marked = dirty || nestedDirty
  const tinted = dirty || (nestedDirty && !expanded)
  return (
    <Accordion
      id={sectionId}
      disabled={disabled}
      data-unavailable={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      aria-label={
        disabled
          ? [title, progress && messages.editor.readiness[progress], summary]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
      data-admin-section={sectionId ? true : undefined}
      expanded={expanded}
      data-unsaved={marked || undefined}
      onChange={(_, next) => {
        if (expansion) {
          expansion.change(next)
        } else {
          sections.toggle(key, next)
        }
      }}
      slotProps={{
        region: status ? { 'aria-labelledby': `${id}-title` } : undefined,
        transition: { unmountOnExit: false },
      }}
      sx={{
        scrollMarginBlockStart: {
          xs: `var(--admin-section-scroll-margin, ${stickySectionsScrollMargin})`,
          md: 'var(--admin-section-scroll-margin, 8px)',
        },
        minWidth: 0,
        '&.Mui-disabled': {
          backgroundImage: progress === 'inapplicable' ? 'none' : undefined,
          bgcolor:
            progress === 'inapplicable'
              ? 'color-mix(in srgb, var(--mui-palette-background-paper) 50%, black)'
              : 'background.paper',
        },
        '& .MuiAccordionSummary-root.Mui-disabled': { opacity: 1, color: 'text.secondary' },
        counterIncrement: sections.numbered ? 'hike-section' : undefined,
        '&::before': { display: 'none' },
        bgcolor: tinted ? unsavedSurface : undefined,
        ...(tinted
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
          canFillFromImport || sections.numbered || indexed
            ? `${id}-title${marked ? ` ${id}-dirty` : ''}`
            : undefined
        }
        aria-describedby={
          [
            canFillFromImport ? `${id}-import` : '',
            status ? `${id}-status` : '',
            validationError ? `${id}-validation` : '',
            (indexed || sections.numbered) && progress && !status && !validationError
              ? `${id}-progress`
              : '',
            (indexed || sections.numbered) && summary && !expanded ? `${id}-summary` : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
        expandIcon={<span aria-hidden="true">⌄</span>}
      >
        {definition ? (
          <Typography component="span" color="text.secondary" aria-hidden>
            {definition.number}.
          </Typography>
        ) : (
          sections.numbered && (
            <Typography
              component="span"
              color="text.secondary"
              aria-hidden="true"
              sx={{ '&::before': { content: 'counter(hike-section) "."' } }}
            />
          )
        )}
        <Typography variant="h6" component="span" id={`${id}-title`}>
          {title}
        </Typography>
        {status && <span id={`${id}-status`}>{status}</span>}
        {(indexed || sections.numbered) && progress && !status && !validationError && (
          <Chip
            id={`${id}-progress`}
            size="small"
            variant="outlined"
            sx={readinessChipSx(
              progress === 'action' || progress === 'unknown' ? 'optional' : progress,
            )}
            label={messages.editor.readiness[progress]}
          />
        )}
        {validationError && (
          <Chip
            id={`${id}-validation`}
            size="small"
            variant="outlined"
            color="error"
            label={messages.editor.validationError}
          />
        )}
        {(indexed || sections.numbered) && summary && !expanded && (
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
            <Chip
              size="small"
              color="info"
              variant="outlined"
              label={messages.hikeImport.fieldBadge}
            />
          </span>
        )}
        {(dirty !== undefined || nestedDirty !== undefined) && (
          <UnsavedBadge reserved={!marked} id={`${id}-dirty`} label={messages.unsavedChanges} />
        )}
      </AccordionSummary>
      <AccordionDetails
        sx={{ paddingInline: { xs: pixels(mobileEditorInset), md: pixels(editorSectionInset) } }}
      >
        <EditorSectionOpen.Provider value={expanded}>{children}</EditorSectionOpen.Provider>
      </AccordionDetails>
    </Accordion>
  )
}
