'use client'

import type { ReactNode } from 'react'
import { Stack, Typography } from '@mui/material'

import { AdminBreadcrumbs } from './AdminBreadcrumbs'
import { useEditorRead } from './useEditorRead'
import { ReadError } from './ReadError'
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
  return (
    <>
      {data ? (
        children(data, refresh, refreshing)
      ) : (
        <Stack gap={1}>
          <AdminBreadcrumbs />
          {!error && (
            <Typography component="p" variant="listingName" fontWeight="regular">
              {messages.loading}
            </Typography>
          )}
          {error && <ReadError message={error} retry={refresh} />}
        </Stack>
      )}
      {data && error && <ReadError message={error} retry={refresh} />}
    </>
  )
}
