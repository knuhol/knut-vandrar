'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useId,
  useLayoutEffect,
  useRef,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { ReadError } from '../ReadError'
import styles from './AdminPage.module.scss'

import messages from '@/admin/messages/en.json'

type Read = { pending: boolean; error?: string | false; retry: () => void }
type FailedRead = { error: string; retry: () => void }
type Status = 'loading' | 'ready' | FailedRead[]
export const ADMIN_PAGE_LOADER_DELAY = 150

function AdminPageLoader() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(true)
    }, ADMIN_PAGE_LOADER_DELAY)
    return () => {
      window.clearTimeout(timer)
    }
  }, [])

  return (
    <div className={styles.loading} data-admin-page-loading>
      <span className={styles.announcement} data-admin-page-announcement role="status">
        {messages.loading}
      </span>
      {visible && (
        <span
          className={styles.spinner}
          data-admin-page-spinner
          role="progressbar"
          aria-label={messages.loading}
        />
      )}
    </div>
  )
}

const initialStatus = () => 'loading' as const
const alreadyVisible = () => true
const initiallyHidden = () => false
const noSubscription = () => () => undefined

function createPageRead() {
  let status: Status = 'loading'
  let queued = false
  const reads = new Map<string, Read>()
  const listeners = new Set<() => void>()

  function update() {
    if (queued || status === 'ready') {
      return
    }
    // Collect reads from the entire commit, including children mounted by a completed read.
    queued = true
    void Promise.resolve().then(() => {
      queued = false
      const failures = [...reads.values()].flatMap(({ error, retry }) =>
        error ? [{ error, retry }] : [],
      )

      let next: Status
      if (failures.length > 0) {
        next = failures
      } else if (reads.size > 0) {
        next = 'loading'
      } else {
        next = 'ready'
      }

      if (next !== status) {
        status = next
        for (const notify of listeners) {
          notify()
        }
      }

      return undefined
    })
  }

  return {
    add(id: string, read: Read) {
      if (status !== 'ready') {
        reads.set(id, read)
        update()
      }
      return () => {
        reads.delete(id)
        update()
      }
    },
    start: update,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    snapshot: () => status,
    visible: () => status === 'ready',
  }
}

const PageRead = createContext<ReturnType<typeof createPageRead> | null>(null)

export function useAdminPageVisible() {
  const page = useContext(PageRead)
  return useSyncExternalStore(
    page?.subscribe ?? noSubscription,
    page?.visible ?? alreadyVisible,
    page ? initiallyHidden : alreadyVisible,
  )
}

export function useInitialAdminRead({ pending, error, retry }: Read) {
  const page = useContext(PageRead)
  const id = useId()
  const retryCurrent = useRef(retry)
  useLayoutEffect(() => {
    retryCurrent.current = retry
  }, [retry])
  useLayoutEffect(() => {
    if (pending || error) {
      return page?.add(id, {
        pending,
        error,
        retry: () => {
          retryCurrent.current()
        },
      })
    }
  }, [page, id, pending, error])
}

/** Key this boundary by page identity. Only initial presentation reads participate. */
export function AdminPage({ children }: { children: ReactNode }) {
  const page = useMemo(() => createPageRead(), [])
  const status = useSyncExternalStore(page.subscribe, page.snapshot, initialStatus)
  useLayoutEffect(() => {
    page.start()
  }, [page])

  return (
    <>
      {status === 'loading' && <AdminPageLoader />}
      {Array.isArray(status) && (
        <ReadError
          message={[...new Set(status.map(({ error }) => error))].join('\n')}
          retry={() => {
            for (const { retry } of status) {
              retry()
            }
          }}
        />
      )}
      <div data-admin-page hidden={status !== 'ready'} className={styles.presentation}>
        <PageRead.Provider value={page}>{children}</PageRead.Provider>
      </div>
    </>
  )
}
