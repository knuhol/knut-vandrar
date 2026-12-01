'use client'

import { useCallback, useEffect, useRef } from 'react'
import { Refine } from '@refinedev/core'
import { Typography } from '@mui/material'

import { SearchWorkspace } from './SearchWorkspace'
import { AdminShell } from './AdminShell'
import { MapShareSettings } from './MapShareSettings'
import { ResourceEditor } from './ResourceEditor'
import { ResourceList } from './ResourceList'
import { TrackCollections } from './TrackCollections'
import { TranslationRequest } from './Translations'
import { ChooseHike } from './ChooseHike'
import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { resources } from '@/admin/resources'
import { isHikeChild, type AdminRoute } from '@/admin/routes'

export function AdminApp({ route }: { route: AdminRoute }) {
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
    window.addEventListener('beforeunload', prevent)
    return () => {
      window.removeEventListener('beforeunload', prevent)
    }
  }, [])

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
      <AdminShell
        active={active}
        canSignOut={() => !dirty.current || window.confirm(messages.discardUnsavedChanges)}
        onSignedOut={() => {
          onDirtyChange(false)
        }}
      >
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
          <TrackCollections selection={route.selection} onDirtyChange={onDirtyChange} />
        )}
        {route.workspace === 'choose-hike' && <ChooseHike resource={route.child} />}
        {route.workspace === 'translations' && <TranslationRequest />}
        {route.workspace === 'settings' && (
          <>
            <Typography component="h1" variant="h5">
              {messages.mapshareSettings}
            </Typography>
            <MapShareSettings onDirtyChange={onDirtyChange} />
          </>
        )}
      </AdminShell>
    </Refine>
  )
}
