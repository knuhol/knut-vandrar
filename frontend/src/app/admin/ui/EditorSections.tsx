'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Box, styled } from '@mui/material'

import { useAdminPageVisible, useInitialAdminRead } from './AdminPage'
import { SectionIndex } from './SectionIndex'
import { focusEditorIssue } from './SectionSave'
import {
  editorIndexWidth,
  formColumnGap,
  pixels,
  sideIndexLayout,
  stickySectionsScrollMargin,
} from './adminFormLayout'
import type { NumberedSection, SectionInfo } from '@/admin/editorStructure'
import { valuesEqual } from '@/admin/resources'

export const EditorSectionList = styled('div')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1),
  minWidth: 0,
}))

type Report = Omit<SectionInfo, 'id' | 'title'>
interface SectionState {
  structure?: NumberedSection[]
  report: (id: string, report: Partial<Report>) => void
  isExpanded: (id: string) => boolean
  numbered: boolean
  toggle: (id: string, expanded: boolean) => void
}

const SectionsContext = createContext<SectionState | null>(null)

function sameStructure(first?: SectionInfo[], second?: SectionInfo[]) {
  return (
    first !== undefined &&
    second !== undefined &&
    first.length === second.length &&
    first.every((section, index) => valuesEqual({ ...section }, { ...second[index] }))
  )
}

async function settleAccordions(body: HTMLElement | null) {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        resolve()
      }),
    ),
  )
  const transitions = (
    typeof body?.getAnimations === 'function' ? body.getAnimations({ subtree: true }) : []
  ).filter(
    (animation) =>
      'transitionProperty' in animation &&
      /^(height|margin.*)$/.test(String(animation.transitionProperty)),
  )
  await Promise.allSettled(transitions.map((animation) => animation.finished))
}

function subscribeToFragment(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => {
    window.removeEventListener('hashchange', onChange)
  }
}

const fragmentSnapshot = () => window.location.hash.slice(1)
const emptyFragment = () => ''

export function EditorSections({
  children,
  header,
  structure,
  aliases,
  numbered = false,
  initialSection = null,
  linked = false,
  indicateDirty = false,
  sequentialNavigation = false,
  disableUnavailableLinks = false,
}: {
  aliases?: Record<string, string>
  header?: React.ReactNode
  structure?: SectionInfo[]
  children: React.ReactNode | ((sections: NumberedSection[]) => React.ReactNode)
  numbered?: boolean
  linked?: boolean
  disableUnavailableLinks?: boolean
  sequentialNavigation?: boolean
  indicateDirty?: boolean
  initialSection?: string | null
}) {
  const [expandedId, setExpandedId] = useState(initialSection)
  const [beforeFirstNavigation, setBeforeFirstNavigation] = useState(true)
  const pageVisible = useAdminPageVisible()
  const fragment = useSyncExternalStore(subscribeToFragment, fragmentSnapshot, emptyFragment)
  const destination = aliases?.[fragment] ?? fragment
  const initialDestination =
    linked && beforeFirstNavigation && structure?.some(({ id }) => id === destination)
      ? destination
      : null
  const activeSection = initialDestination ?? expandedId
  const navigationVersion = useRef(0)
  const body = useRef<HTMLDivElement>(null)
  const lastDestination = useRef<string | null>(null)
  const flash = useRef<Animation | null>(null)
  const cancelNavigation = useCallback(() => {
    ++navigationVersion.current
    flash.current?.cancel()
  }, [])
  const [reports, setReports] = useState<Partial<Record<string, Partial<Report>>>>({})
  const report = useCallback((id: string, next: Partial<Report>) => {
    setReports((current) => {
      const previous = current[id]
      if (
        previous?.progress === next.progress &&
        previous?.required === next.required &&
        previous?.optionalTranslationsMissing === next.optionalTranslationsMissing &&
        previous?.summary === next.summary &&
        previous?.dirty === next.dirty &&
        previous?.disabled === next.disabled
      ) {
        return current
      }
      return { ...current, [id]: next }
    })
  }, [])
  const [presentedStructure, setPresentedStructure] = useState(structure)
  if (structure !== presentedStructure && !sameStructure(structure, presentedStructure)) {
    setPresentedStructure(structure)
  }
  const sections = useMemo(
    () => (presentedStructure ?? []).map((section, index) => ({ ...section, number: index + 1 })),
    [presentedStructure],
  )
  const indexSections = useMemo(
    () =>
      sections.map((section) => ({
        ...section,
        ...reports[section.id],
        dirty: indicateDirty && reports[section.id]?.dirty,
      })),
    [sections, reports, indicateDirty],
  )
  const content = typeof children === 'function' ? children(sections) : children
  const defaultSection = useRef(initialSection)
  const follow = useCallback(
    (id: string) => {
      const target = document.getElementById(id)
      if (!target?.hasAttribute('data-admin-section')) {
        return
      }
      const version = ++navigationVersion.current
      const alreadyOpen =
        target.querySelector('.MuiAccordionSummary-root')?.getAttribute('aria-expanded') === 'true'
      const column = body.current
      if (sequentialNavigation && column) {
        // Preserve the scroll range while the old panel collapses, including near the document end.
        column.style.minHeight =
          String(Math.max(0, window.innerHeight - column.getBoundingClientRect().top)) + 'px'
        setExpandedId(alreadyOpen ? id : null)
      } else {
        setExpandedId(id)
      }
      flash.current?.cancel()
      const superseded = () => version !== navigationVersion.current || !target.isConnected
      async function reveal(target: HTMLElement) {
        await settleAccordions(body.current)
        if (superseded()) {
          return
        }
        const heading = target.querySelector<HTMLElement>('.MuiAccordionSummary-root')
        const focusTarget = target.dataset.unavailable ? target : heading
        focusTarget?.focus({ preventScroll: true })
        if (sequentialNavigation || lastDestination.current !== id) {
          if (sequentialNavigation && column) {
            const top = column.getBoundingClientRect().top
            column.style.minHeight =
              String(
                window.innerHeight + Math.max(-top, target.getBoundingClientRect().top - top),
              ) + 'px'
          }
          target.scrollIntoView({ block: 'start', behavior: 'instant' })
        }
        if (sequentialNavigation) {
          // Instant scrolling completes synchronously. Read layout on the next frame before opening.
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => {
              resolve()
            }),
          )
          if (superseded()) {
            return
          }
          if (!alreadyOpen && !target.dataset.unavailable) {
            setExpandedId(id)
            await settleAccordions(body.current)
            if (superseded()) {
              return
            }
          }
        }
        if (sequentialNavigation && column) {
          column.style.minHeight =
            String(Math.max(0, window.innerHeight - column.getBoundingClientRect().top)) + 'px'
        }
        lastDestination.current = id
        if (typeof target.animate === 'function') {
          const base = getComputedStyle(target).backgroundColor
          const tint = `color-mix(in srgb, var(--admin-destination-color), ${base} var(--admin-destination-base))`
          const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
          flash.current = target.animate(
            [{ backgroundColor: tint }, { backgroundColor: reduced ? tint : base }],
            { duration: 1500, easing: 'ease-out' },
          )
        }
      }
      void reveal(target)
    },
    [sequentialNavigation],
  )
  useEffect(() => {
    if (!linked || !pageVisible) {
      return
    }
    function followFragment() {
      setBeforeFirstNavigation(false)
      const fragment = window.location.hash.slice(1)
      const section = aliases?.[fragment] ?? fragment
      if (section && document.getElementById(section)?.hasAttribute('data-admin-section')) {
        follow(section)
      } else {
        lastDestination.current = null
        cancelNavigation()
        setExpandedId(defaultSection.current)
      }
    }
    // A bookmarked visit starts with its destination instead of the default panel.
    followFragment()
    window.addEventListener('hashchange', followFragment)
    return () => {
      cancelNavigation()
      window.removeEventListener('hashchange', followFragment)
    }
  }, [linked, cancelNavigation, aliases, follow, pageVisible])

  useEffect(() => {
    const root = body.current
    function reveal(event: Event) {
      if (!(event.target instanceof HTMLElement)) {
        return
      }
      const section = event.target.closest<HTMLElement>('[data-admin-section]')
      if (!section || section.dataset.unavailable) {
        return
      }
      cancelNavigation()
      const version = navigationVersion.current
      setExpandedId(section.id)
      const target = event.target
      async function focusInvalid() {
        await settleAccordions(root)
        if (version !== navigationVersion.current || !target.isConnected) {
          return
        }
        focusEditorIssue(target)
      }
      void focusInvalid()
    }
    root?.addEventListener('admin-reveal-error', reveal)
    return () => {
      root?.removeEventListener('admin-reveal-error', reveal)
    }
  }, [cancelNavigation])
  const toggle = useCallback(
    (id: string, expanded: boolean) => {
      lastDestination.current = null
      cancelNavigation()
      setExpandedId(expanded ? id : null)
      if (linked && document.getElementById(id)?.hasAttribute('data-admin-section')) {
        const url = new URL(window.location.href)
        url.hash = expanded ? id : ''
        window.history.replaceState(window.history.state, '', url)
      }
    },
    [cancelNavigation, linked],
  )
  const context = useMemo<SectionState>(
    () => ({
      isExpanded: (id) => activeSection === id,
      structure: sections,
      report,
      numbered,
      toggle,
    }),
    [activeSection, sections, report, numbered, toggle],
  )
  return (
    <SectionsContext.Provider value={context}>
      {structure ? (
        <Box sx={{ container: 'editorWorkspace / inline-size', minWidth: 0 }}>
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
              '--admin-section-scroll-margin': stickySectionsScrollMargin,
              [sideIndexLayout]: {
                display: 'grid',
                gap: formColumnGap,
                gridTemplateColumns: `minmax(0, 1fr) ${pixels(editorIndexWidth)}`,
                gridTemplateAreas: header ? '"header header" "body sections"' : '"body sections"',
                '--admin-section-scroll-margin': '8px',
              },
            }}
          >
            <SectionIndex
              disableUnavailableLinks={disableUnavailableLinks}
              sections={indexSections}
              expandedId={activeSection}
              follow={follow}
            />
            {header && (
              <Box data-editor-section-content sx={{ gridArea: 'header', minWidth: 0 }}>
                {header}
              </Box>
            )}
            <EditorSectionList
              data-editor-section-content
              ref={body}
              sx={{
                gridArea: 'body',
                overflowAnchor: sequentialNavigation ? 'none' : undefined,
              }}
            >
              {content}
            </EditorSectionList>
          </Box>
        </Box>
      ) : numbered ? (
        <EditorSectionList ref={body} sx={{ counterReset: 'hike-section' }}>
          {content}
        </EditorSectionList>
      ) : (
        content
      )}
    </SectionsContext.Provider>
  )
}

export function useAdminSectionRead(id: string, ready: boolean) {
  const open = useContext(SectionsContext)?.isExpanded(id) ?? true
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const retry = () => {
    setError('')
    setRevision((current) => current + 1)
  }
  useInitialAdminRead({ pending: open && !ready && !error, error: open && error, retry })
  return { error, setError, retry, revision }
}

export function useEditorSections() {
  const context = useContext(SectionsContext)
  if (!context) {
    throw new Error('EditorSection requires EditorSections')
  }
  return context
}
