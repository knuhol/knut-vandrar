'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Stack } from '@mui/material'

interface SectionState {
  expandedId: string | null
  numbered: boolean
  toggle: (id: string, expanded: boolean) => void
  claimInvalid: (id: string) => boolean
  finishValidation: (id: string) => void
}

const SectionsContext = createContext<SectionState | null>(null)

export function EditorSections({
  children,
  numbered = false,
  initialSection = null,
  linked = false,
}: {
  children: React.ReactNode
  numbered?: boolean
  linked?: boolean
  initialSection?: string | null
}) {
  const [expandedId, setExpandedId] = useState(initialSection)
  const validating = useRef<string | null>(null)
  useEffect(() => {
    if (!linked) {
      return
    }
    function followFragment() {
      const section = window.location.hash.slice(1)
      const target = document.getElementById(section)
      if (target?.hasAttribute('data-admin-section')) {
        setExpandedId(section)
        target.scrollIntoView({ block: 'start' })
      }
    }
    followFragment()
    window.addEventListener('hashchange', followFragment)
    return () => {
      window.removeEventListener('hashchange', followFragment)
    }
  }, [linked])

  return (
    <SectionsContext.Provider
      value={{
        expandedId,
        numbered,
        toggle: (id, expanded) => {
          validating.current = null
          setExpandedId(expanded ? id : null)
          if (linked && document.getElementById(id)?.hasAttribute('data-admin-section')) {
            const url = new URL(window.location.href)
            url.hash = expanded ? id : ''
            window.history.replaceState(window.history.state, '', url)
          }
        },
        claimInvalid: (id) => {
          if (validating.current === null) {
            validating.current = id
            setExpandedId(id)
          }
          return validating.current === id
        },
        finishValidation: (id) => {
          if (validating.current === id) {
            validating.current = null
          }
        },
      }}
    >
      {numbered ? (
        <Stack spacing={2} sx={{ counterReset: 'hike-section' }}>
          {children}
        </Stack>
      ) : (
        children
      )}
    </SectionsContext.Provider>
  )
}

export function useEditorSections() {
  const context = useContext(SectionsContext)
  if (!context) {
    throw new Error('EditorSection requires EditorSections')
  }
  return context
}
