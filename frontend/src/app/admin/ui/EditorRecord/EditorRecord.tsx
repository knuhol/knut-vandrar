'use client'

import type { ReactNode } from 'react'
import { Stack } from '@mui/material'

import { AdminBreadcrumbs } from '../AdminBreadcrumbs/AdminBreadcrumbs'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { OperationStatus } from '../PersistenceControls/PersistenceControls'
import { useEditorRead } from '../useEditorRead'
import { ReadError } from '../ReadError'
import styles from './EditorRecord.module.scss'
import messages from '@/admin/messages/en.json'

/** The caller keys this boundary by entity. Refreshes retain its last successful read. */
export function EditorRecord<T extends object>({
  read,
  children,
}: {
  read: (signal: AbortSignal) => Promise<T>
  children: (data: T, refresh: () => void, refreshing: boolean) => ReactNode
}) {
  const { data, refresh, refreshing, error } = useEditorRead(read)
  useInitialAdminRead({ pending: !data && !error, error: data ? false : error, retry: refresh })

  return (
    <>
      {data ? (
        children(data, refresh, refreshing)
      ) : (
        <Stack className={styles.workspace}>
          <AdminBreadcrumbs />
          {!error && <OperationStatus label={messages.loading} />}
          {error && <ReadError message={error} retry={refresh} />}
        </Stack>
      )}
      {data && error && <ReadError message={error} retry={refresh} />}
    </>
  )
}
