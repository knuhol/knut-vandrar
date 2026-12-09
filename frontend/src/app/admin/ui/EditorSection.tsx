'use client'

import { createContext, useEffect, useId } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Chip,
  Stack,
  Typography,
} from '@mui/material'
import { IconWand } from '@tabler/icons-react'

import {
  editorSectionInset,
  mobileEditorInset,
  pixels,
  stickySectionsScrollMargin,
} from './adminFormLayout'
import { UnsavedBadge } from './UnsavedBadge'
import { useEditorSections } from './EditorSections'
import { readinessBadgeTone, sectionReadinessBadges, type Readiness } from '@/admin/editorStructure'
import { adminColor, readinessChipSx, unsavedSurface } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

export const EditorSectionOpen = createContext(true)

export function EditorSection({
  title: fallbackTitle,
  children,
  disabled: detailDisabled,
  dirty,
  nestedDirty,
  automationEnabled = false,
  validationError = false,
  optionalTranslationsMissing: detailTranslationGap,
  sectionId,
  summary: detailSummary,
  progress: detailProgress,
  required: detailRequired,
  status,
  expansion,
}: {
  title: string
  disabled?: boolean
  children?: React.ReactNode
  nestedDirty?: boolean
  dirty?: boolean
  automationEnabled?: boolean
  validationError?: boolean
  optionalTranslationsMissing?: boolean
  sectionId?: string
  summary?: string
  progress?: Readiness
  required?: boolean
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
  const progress = detailProgress ?? definition?.progress
  const badges =
    (indexed || sections.numbered) &&
    progress &&
    !status &&
    (!validationError || progress === 'missing')
      ? sectionReadinessBadges({
          progress,
          required: detailRequired ?? definition?.required,
          optionalTranslationsMissing:
            detailTranslationGap ?? definition?.optionalTranslationsMissing,
        })
      : []
  useEffect(() => {
    if (indexed && sectionId) {
      report(sectionId, {
        dirty: Boolean(dirty || nestedDirty),
        ...(detailProgress && { progress: detailProgress }),
        ...(detailRequired !== undefined && { required: detailRequired }),
        ...(detailTranslationGap !== undefined && {
          optionalTranslationsMissing: detailTranslationGap,
        }),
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
    detailRequired,
    detailTranslationGap,
    detailSummary,
    detailDisabled,
    report,
  ])
  const disabled = detailDisabled ?? definition?.disabled
  const summary = detailSummary ?? definition?.summary
  const expanded = !disabled && (expansion?.open ?? sections.isExpanded(key))
  const showSummary = Boolean((indexed || sections.numbered) && summary && !expanded)
  const marked = dirty || nestedDirty
  const tinted = dirty || (nestedDirty && !expanded)
  return (
    <Accordion
      id={sectionId}
      disabled={disabled}
      data-unavailable={disabled || undefined}
      data-admin-disabled-panel={disabled || undefined}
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
        backgroundColor: tinted ? unsavedSurface : 'background.paper',
        counterIncrement: sections.numbered ? 'hike-section' : undefined,
        '&::before': { display: 'none' },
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
          automationEnabled || sections.numbered || indexed
            ? `${id}-title${marked ? ` ${id}-dirty` : ''}`
            : undefined
        }
        aria-describedby={
          [
            automationEnabled ? `${id}-automation` : '',
            status ? `${id}-status` : '',
            validationError ? `${id}-validation` : '',
            ...badges.map((badge) => `${id}-${badge}`),
            showSummary ? `${id}-summary` : '',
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
        {automationEnabled && (
          <span
            style={{ color: 'var(--mui-palette-primary-main)', display: 'inline-flex' }}
            id={`${id}-automation`}
            title={messages.wand.sectionEnabled}
          >
            <IconWand size={14} role="img" aria-label={messages.wand.sectionEnabled} />
          </span>
        )}
        {(status ||
          progress ||
          validationError ||
          showSummary ||
          dirty !== undefined ||
          nestedDirty !== undefined) && (
          <Stack
            component="span"
            direction="row"
            useFlexGap
            flexWrap="wrap"
            gap={1}
            alignItems="center"
            minWidth={0}
          >
            {status && <span id={`${id}-status`}>{status}</span>}
            {badges.map((badge) => (
              <Chip
                key={badge}
                id={`${id}-${badge}`}
                size="small"
                variant="outlined"
                sx={readinessChipSx(readinessBadgeTone(badge))}
                label={messages.editor.readiness[badge]}
              />
            ))}
            {validationError && (
              <Chip
                id={`${id}-validation`}
                size="small"
                variant="outlined"
                color="error"
                label={messages.editor.validationError}
              />
            )}
            {showSummary && (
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
            {(dirty !== undefined || nestedDirty !== undefined) && (marked || !showSummary) && (
              <UnsavedBadge reserved={!marked} id={`${id}-dirty`} label={messages.unsavedChanges} />
            )}
          </Stack>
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
