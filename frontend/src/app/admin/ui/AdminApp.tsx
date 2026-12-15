'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Refine } from '@refinedev/core'
import { Alert, Button } from '@mui/material'
import { DevelopmentTools } from '../developmentTools/DevelopmentTools/DevelopmentTools'
import { FieldShell } from '../field/FieldShell/FieldShell'
import { FieldWorkspace } from '../field/FieldWorkspace/FieldWorkspace'
import { AdminConfirmation } from './AdminConfirmation/AdminConfirmation'
import { ApiAccess } from './ApiAccess/ApiAccess'
import { AdminPage } from './AdminPage/AdminPage'

import { SearchWorkspace } from './SearchWorkspace/SearchWorkspace'
import { AdminShell } from './AdminShell/AdminShell'
import { AdminShortcuts } from './AdminShortcuts'
import { GarminWorkspace } from './GarminWorkspace/GarminWorkspace'
import type { DeploymentEnvironment } from './EnvironmentIndicator/EnvironmentIndicator'
import { ResourceEditor } from './ResourceEditor/ResourceEditor'
import { ResourceList } from './ResourceList'
import { TagsWorkspace } from './Tags/TagsWorkspace'
import { TrackCollections } from './TrackCollections/TrackCollections'
import { TranslationRequest } from './Translations/Translations'
import { TranslationConfigurations } from './TranslationConfigurations/TranslationConfigurations'
import type { ShortcutPlatform } from './ShortcutButton/ShortcutButton'
import { AdminNavigate, type AdminNavigation } from './useAdminNavigate'
import { useAdminNavigation } from './useAdminNavigation'
import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'
import type { AdminRoute } from '@/admin/routes'

export function AdminApp({
  route,
  environment,
  navigateTo,
  shortcutPlatform,
}: {
  route: AdminRoute
  environment: DeploymentEnvironment
  navigateTo?: AdminNavigation
  shortcutPlatform?: ShortcutPlatform
}) {
  const [expired, setExpired] = useState(false)
  const dirty = useRef(false)
  const onDirtyChange = useCallback((changed: boolean) => {
    dirty.current = changed
  }, [])
  const isDirty = useCallback(() => dirty.current, [])
  const clearDirty = useCallback(() => {
    onDirtyChange(false)
  }, [onDirtyChange])
  const { navigate, confirmLeave } = useAdminNavigation(isDirty, clearDirty, navigateTo)
  useEffect(() => {
    const expire = () => {
      setExpired(true)
    }
    const restored = () => {
      setExpired(false)
    }
    window.addEventListener('admin-session-expired', expire)
    window.addEventListener('admin-session-restored', restored)

    return () => {
      window.removeEventListener('admin-session-expired', expire)
      window.removeEventListener('admin-session-restored', restored)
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
  const shortcuts = <AdminShortcuts navigate={navigate} />
  if (route.workspace === 'field') {
    return (
      <AdminNavigate.Provider value={navigate}>
        {shortcuts}
        <FieldShell>
          <AdminConfirmation />
          {sessionNotice}
          <AdminPage>
            <FieldWorkspace onDirtyChange={onDirtyChange} />
          </AdminPage>
        </FieldShell>
      </AdminNavigate.Provider>
    )
  }

  return (
    <AdminNavigate.Provider value={navigate}>
      {shortcuts}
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
          canSignOut={confirmLeave}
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
            {route.workspace === 'api-access' && <ApiAccess />}
            {route.workspace === 'search' && <SearchWorkspace />}
            {route.workspace === 'resource' &&
              (route.recordId ? (
                <ResourceEditor
                  key={route.resource.name + '/' + route.recordId}
                  resource={route.resource}
                  recordId={route.recordId}
                  developer={environment === 'local'}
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
    </AdminNavigate.Provider>
  )
}
