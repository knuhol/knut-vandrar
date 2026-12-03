'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Refine } from '@refinedev/core'
import { Alert, Button } from '@mui/material'
import { DevelopmentTools } from '../developmentTools/DevelopmentTools'
import { FieldShell } from '../field/FieldShell'
import { FieldWorkspace } from '../field/FieldWorkspace'
import { AdminConfirmation } from './AdminConfirmation'

import { SearchWorkspace } from './SearchWorkspace'
import { AdminShell } from './AdminShell'
import { GarminWorkspace } from './GarminWorkspace'
import type { DeploymentEnvironment } from './EnvironmentIndicator'
import { ResourceEditor } from './ResourceEditor'
import { ResourceList } from './ResourceList'
import { TrackCollections } from './TrackCollections'
import { TranslationRequest } from './Translations'
import { TranslationConfigurations } from './TranslationConfigurations'
import { ChooseHike } from './ChooseHike'
import { confirmAdmin } from '@/admin/confirm'
import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'
import { isHikeChild, type AdminRoute } from '@/admin/routes'

export function AdminApp({
  route,
  environment,
}: {
  route: AdminRoute
  environment: DeploymentEnvironment
}) {
  const [expired, setExpired] = useState(false)
  const dirty = useRef(false)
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
        !dirty.current ||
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
      event.preventDefault()
      event.stopPropagation()
      if (await confirmAdmin('discard', messages.discardUnsavedChanges)) {
        dirty.current = false
        window.location.assign(next.href)
      }
    }
    function onNavigate(event: MouseEvent) {
      void navigate(event)
    }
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
    }
  }, [])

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
        <AdminConfirmation presentation="field" />
        {sessionNotice}
        <FieldWorkspace onDirtyChange={onDirtyChange} />
      </FieldShell>
    )
  }

  const active =
    route.workspace === 'resource'
      ? isHikeChild(route.resource.name)
        ? 'hikes'
        : route.resource.name
      : route.workspace === 'choose-hike'
        ? 'hikes'
        : route.workspace
  return (
    <Refine
      dataProvider={dataProvider}
      resources={resources.map((item) => ({ name: item.name }))}
      options={{ disableTelemetry: true }}
    >
      <AdminConfirmation />
      <AdminShell
        active={active}
        environment={environment}
        canSignOut={async () =>
          !dirty.current || (await confirmAdmin('discard', messages.discardUnsavedChanges))
        }
        onSignedOut={() => {
          onDirtyChange(false)
        }}
      >
        {sessionNotice}
        {route.workspace === 'search' && <SearchWorkspace />}
        {route.workspace === 'resource' &&
          (route.recordId ? (
            <ResourceEditor
              key={route.resource.name + '/' + route.recordId}
              resource={route.resource}
              recordId={route.recordId}
              hikeId={route.hikeId}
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
        {route.workspace === 'choose-hike' && <ChooseHike resource={route.child} />}
        {route.workspace === 'translations' && <TranslationRequest onDirtyChange={onDirtyChange} />}
        {route.workspace === 'translation-configurations' && (
          <TranslationConfigurations onDirtyChange={onDirtyChange} />
        )}
        {route.workspace === 'dev-tools' && environment === 'local' && <DevelopmentTools />}
        {route.workspace === 'garmin-inreach' && <GarminWorkspace onDirtyChange={onDirtyChange} />}
      </AdminShell>
    </Refine>
  )
}
