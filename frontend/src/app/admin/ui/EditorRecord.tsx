'use client'

import type { ReactNode } from 'react'
import { Typography } from '@mui/material'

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
      {data
        ? children(data, refresh, refreshing)
        : !error && (
            <Typography component="p" variant="listingName" fontWeight="regular">
              {messages.loading}
            </Typography>
          )}
      {error && <ReadError message={error} retry={refresh} />}
    </>
  )
}
