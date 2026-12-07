'use client'

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEventHandler,
  type MouseEvent,
  type MouseEventHandler,
  type ReactNode,
} from 'react'

import styles from './MediaModal.module.css'

import { MediaControl } from './MediaControl/MediaControl'

function closeDialog(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest('dialog')?.close()
}

export function MediaModal({
  title,
  closeLabel,
  children,
  onClose,
  onKeyDown,
  keyboardShortcuts,
  fullscreenLabels,
}: {
  title: string
  closeLabel: string
  children: ReactNode | ((close: MouseEventHandler<HTMLButtonElement>) => ReactNode)
  onClose: () => void
  onKeyDown?: KeyboardEventHandler<HTMLDialogElement>
  keyboardShortcuts?: string
  fullscreenLabels?: { enter: string; exit: string }
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const fullscreenOperation = useRef<Promise<void> | null>(null)
  const supported =
    fullscreenLabels &&
    surface?.ownerDocument.fullscreenEnabled &&
    typeof surface.requestFullscreen === 'function' &&
    typeof surface.ownerDocument.exitFullscreen === 'function'

  useEffect(() => {
    if (!supported) {
      return
    }
    const owner = surface.ownerDocument
    function syncFullscreen() {
      setFullscreen(owner.fullscreenElement === surface)
    }
    owner.addEventListener('fullscreenchange', syncFullscreen)
    return () => {
      owner.removeEventListener('fullscreenchange', syncFullscreen)
    }
  }, [supported, surface])

  function toggleFullscreen() {
    if (!surface || fullscreenOperation.current) {
      return
    }
    const owner = surface.ownerDocument
    fullscreenOperation.current = (
      owner.fullscreenElement === surface ? owner.exitFullscreen() : surface.requestFullscreen()
    )
      .catch(() => undefined)
      .finally(() => {
        fullscreenOperation.current = null
      })
  }

  async function closeViewer(event: MouseEvent<HTMLButtonElement>) {
    const element = event.currentTarget.closest('dialog')
    if (fullscreenOperation.current) {
      await fullscreenOperation.current
    }
    if (surface && surface.ownerDocument.fullscreenElement === surface) {
      await surface.ownerDocument.exitFullscreen().catch(() => undefined)
    }
    element?.close()
  }

  useEffect(() => {
    const element = dialog.current
    if (!element) {
      return
    }

    const overflow = document.body.style.overflow
    const padding = document.body.style.paddingRight
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    const currentPadding = Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0
    document.body.style.overflow = 'hidden'
    document.body.style.paddingRight = `${String(currentPadding + scrollbar)}px`
    element.showModal()

    return () => {
      element.close()
      document.body.style.overflow = overflow
      document.body.style.paddingRight = padding
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      aria-keyshortcuts={keyboardShortcuts}
      className={`fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-ink p-0 text-cream ${styles.dialog}`}
      onClose={(event) => {
        // Ignore a queued cleanup event if Strict Mode has reopened the dialog.
        if (!event.currentTarget.open) {
          onClose()
        }
      }}
      onCancel={(event) => {
        // Some browsers handle Escape before the dialog receives a cancel event.
        if (surface && surface.ownerDocument.fullscreenElement === surface) {
          event.preventDefault()
          toggleFullscreen()
        }
      }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={fullscreenLabels ? setSurface : undefined}
        className={`relative h-full w-full ${styles.surface}`}
      >
        {typeof children === 'function' ? (
          children(closeDialog)
        ) : (
          <>
            <div className={`${styles.closeControl} absolute z-20 flex gap-2`}>
              {supported && (
                <MediaControl
                  action={fullscreen ? 'exitFullscreen' : 'expand'}
                  label={fullscreen ? fullscreenLabels.exit : fullscreenLabels.enter}
                  onClick={toggleFullscreen}
                />
              )}
              <MediaControl
                action="close"
                label={closeLabel}
                onClick={(event) => void closeViewer(event)}
              />
            </div>
            {children}
          </>
        )}
      </div>
    </dialog>
  )
}
