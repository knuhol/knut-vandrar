'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Refine } from '@refinedev/core'
import { Alert, Button } from '@mui/material'
import { DevelopmentTools } from '../developmentTools/DevelopmentTools'
import { FieldShell } from '../field/FieldShell'
import { FieldWorkspace } from '../field/FieldWorkspace'
import { AdminConfirmation } from './AdminConfirmation'
import { AdminPage } from './AdminPage'

import { SearchWorkspace } from './SearchWorkspace'
import { AdminShell } from './AdminShell'
import { GarminWorkspace } from './GarminWorkspace'
import type { DeploymentEnvironment } from './EnvironmentIndicator'
import { ResourceEditor } from './ResourceEditor'
import { ResourceList } from './ResourceList'
import { TagsWorkspace } from './Tags/TagsWorkspace'
import { TrackCollections } from './TrackCollections'
import { TranslationRequest } from './Translations'
import { TranslationConfigurations } from './TranslationConfigurations'
import type { ShortcutPlatform } from './ShortcutButton'
import { confirmAdmin } from '@/admin/confirm'
import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'
import { adminRoute, type AdminRoute } from '@/admin/routes'

export function AdminApp({
  route,
  environment,
  navigateTo,
  shortcutPlatform,
}: {
  route: AdminRoute
  environment: DeploymentEnvironment
  navigateTo?: (href: string) => void
  shortcutPlatform?: ShortcutPlatform
}) {
  const [expired, setExpired] = useState(false)
  const dirty = useRef(false)
  const currentEntry = useRef<NavigationHistoryEntry | null>(null)
  useEffect(() => {
    currentEntry.current = (window as Partial<Window>).navigation?.currentEntry ?? null
  }, [route])
  const onDirtyChange = useCallback((changed: boolean) => {
    dirty.current = changed
  }, [])
  useEffect(() => {
    function prevent(event: BeforeUnloadEvent) {
      if (dirty.current) {
        event.preventDefault()
      }
    }
    async function navigate(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return
      }
      const link = event.target.closest<HTMLAnchorElement>('a[href]')
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) {
        return
      }
      const next = new URL(link.href)
      if (
        next.origin === window.location.origin &&
        next.pathname === window.location.pathname &&
        next.search === window.location.search &&
        next.hash
      ) {
        return
      }
      const adminDestination =
        next.origin === window.location.origin &&
        /^\/admin(?:\/|$)/.test(next.pathname) &&
        adminRoute(next.pathname.split('/').slice(2))
      const clientNavigation = navigateTo && adminDestination
      if (!dirty.current && !clientNavigation) {
        return
      }
      event.preventDefault()
      if (dirty.current) {
        event.stopPropagation()
        link.focus({ preventScroll: true })
        if (!(await confirmAdmin('discard', messages.discardUnsavedChanges))) {
          return
        }
        dirty.current = false
      }
      if (clientNavigation) {
        navigateTo(next.pathname + next.search + next.hash)
      } else {
        window.location.assign(next.href)
      }
    }
    function onNavigate(event: MouseEvent) {
      void navigate(event)
    }
    let restoring: { index: number; delta: number } | undefined
    async function confirmHistory() {
      const retry = restoring
      restoring = undefined
      if (retry && (await confirmAdmin('discard', messages.discardUnsavedChanges))) {
        dirty.current = false
        window.history.go(retry.delta)
      }
    }
    function onHistory(event: PopStateEvent) {
      const active = (window as Partial<Window>).navigation?.currentEntry
      const previous = currentEntry.current
      if (restoring && active?.index === restoring.index) {
        event.stopImmediatePropagation()
        void confirmHistory()
        return
      }
      if (!dirty.current || !active?.url || !previous?.url) {
        return
      }
      const previousUrl = new URL(previous.url)
      const activeUrl = new URL(active.url)
      if (previousUrl.pathname === activeUrl.pathname && previousUrl.search === activeUrl.search) {
        return
      }
      const delta = active.index - previous.index
      if (delta !== 0) {
        event.stopImmediatePropagation()
        restoring = { index: previous.index, delta }
        window.history.go(-delta)
      }
    }
    window.addEventListener('popstate', onHistory, true)
    document.addEventListener('click', onNavigate, true)
    const expire = () => {
      setExpired(true)
    }
    const restored = () => {
      setExpired(false)
    }
    window.addEventListener('admin-session-expired', expire)
    window.addEventListener('admin-session-restored', restored)
    window.addEventListener('beforeunload', prevent)
    return () => {
      window.removeEventListener('admin-session-expired', expire)
      window.removeEventListener('admin-session-restored', restored)
      document.removeEventListener('click', onNavigate, true)
      window.removeEventListener('beforeunload', prevent)
      window.removeEventListener('popstate', onHistory, true)
    }
  }, [navigateTo])

  const sessionNotice = expired && (
    <Alert
      severity="warning"
      action={
        <Button
          href={route.workspace === 'field' ? '/admin/field' : '/admin'}
          target="_blank"
          rel="noopener"
        >
          {messages.persistence.signIn}
        </Button>
      }
    >
      {messages.persistence.session}
    </Alert>
  )
  if (route.workspace === 'field') {
    return (
      <FieldShell>
        <AdminConfirmation />
        {sessionNotice}
        <AdminPage>
          <FieldWorkspace onDirtyChange={onDirtyChange} />
        </AdminPage>
      </FieldShell>
    )
  }

  return (
    <Refine
      dataProvider={dataProvider}
      resources={resources.map((item) => ({ name: item.name }))}
      options={{ disableTelemetry: true }}
    >
      <AdminConfirmation />
      <AdminShell
        route={route}
        environment={environment}
        shortcutPlatform={shortcutPlatform}
        canSignOut={async () =>
          !dirty.current || (await confirmAdmin('discard', messages.discardUnsavedChanges))
        }
        onSignedOut={() => {
          onDirtyChange(false)
        }}
      >
        {sessionNotice}
        <AdminPage key={JSON.stringify(route)}>
          {route.workspace === 'tags' && (
            <TagsWorkspace
              key={(route.group ? 'group/' : 'tag/') + (route.recordId ?? '')}
              route={route}
              onDirtyChange={onDirtyChange}
            />
          )}
          {route.workspace === 'search' && <SearchWorkspace />}
          {route.workspace === 'resource' &&
            (route.recordId ? (
              <ResourceEditor
                key={route.resource.name + '/' + route.recordId}
                resource={route.resource}
                recordId={route.recordId}
                onDirtyChange={onDirtyChange}
              />
            ) : (
              <ResourceList key={route.resource.name} resource={route.resource} />
            ))}
          {route.workspace === 'track-collections' && (
            <TrackCollections
              selection={route.selection}
              creating={route.creating}
              onDirtyChange={onDirtyChange}
            />
          )}
          {route.workspace === 'translations' && (
            <TranslationRequest onDirtyChange={onDirtyChange} />
          )}
          {route.workspace === 'translation-configurations' && (
            <TranslationConfigurations
              key={route.recordId ?? 'directory'}
              recordId={route.recordId}
              assignments={route.assignments}
              onDirtyChange={onDirtyChange}
            />
          )}
          {route.workspace === 'dev-tools' && environment === 'local' && <DevelopmentTools />}
          {route.workspace === 'garmin-inreach' && (
            <GarminWorkspace onDirtyChange={onDirtyChange} />
          )}
        </AdminPage>
      </AdminShell>
    </Refine>
  )
}
