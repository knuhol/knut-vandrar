import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  Box,
  Button,
  FormControlLabel,
  Paper,
  Popper,
  Stack,
  Switch,
  Typography,
} from '@mui/material'
import { IconCheck, IconRefresh, IconRotate, IconArrowBackUp, IconX } from '@tabler/icons-react'

import {
  translationActions,
  translationMessages as m,
  type TranslationAction,
  type TranslationUnit,
} from '@/admin/managedTranslations'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import messages from '@/admin/messages/en.json'

export type TranslationPopoverAnchor = {
  anchor: HTMLButtonElement
  locale: TranslationUnit['locale']
  focus: boolean
}
export function useTranslationPopover() {
  const [menu, setMenu] = useState<TranslationPopoverAnchor>()
  const popupId = useId()
  const closingTimer = useRef<number | undefined>(undefined)
  const cancelClose = useCallback(() => {
    window.clearTimeout(closingTimer.current)
  }, [])
  useEffect(() => cancelClose, [cancelClose])

  const closeMenu = useCallback(
    (restore: boolean) => {
      cancelClose()
      if (restore) {
        menu?.anchor.focus()
      }
      setMenu(undefined)
    },
    [menu, cancelClose],
  )
  const scheduleClose = useCallback(() => {
    cancelClose()
    if (!menu?.focus) {
      closingTimer.current = window.setTimeout(() => {
        setMenu(undefined)
      }, 180)
    }
  }, [cancelClose, menu?.focus])
  const openMenu = useCallback(
    (anchor: HTMLButtonElement, locale: TranslationUnit['locale'], focus: boolean) => {
      cancelClose()
      setMenu((previous) =>
        previous?.anchor === anchor && previous.focus === focus
          ? previous
          : { anchor, locale, focus },
      )
    },
    [cancelClose],
  )
  return { menu, popupId, cancelClose, closeMenu, scheduleClose, openMenu }
}

const actionIcons = {
  approve: IconCheck,
  promote: IconRefresh,
  revoke_approval: IconArrowBackUp,
  request_retranslation: IconRotate,
  cancel_retranslation: IconX,
}

export function TranslationPopover({
  popup,
  id,
  unit,
  pending,
  status,
  onAction,
  close,
  hovered,
  left,
}: {
  popup?: TranslationPopoverAnchor
  id: string
  unit?: TranslationUnit
  pending: boolean
  status?: { label: string; color?: string }
  onAction: (action: TranslationAction) => void
  close: (restoreFocus: boolean) => void
  hovered: () => void
  left: () => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!popup) {
      return
    }
    function outside(event: PointerEvent) {
      const target = event.target
      if (
        target instanceof Node &&
        !paper.current?.contains(target) &&
        !popup?.anchor.contains(target)
      ) {
        close(false)
      }
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [popup, close])
  useEffect(() => {
    if (popup?.focus) {
      const frame = requestAnimationFrame(() => {
        const first =
          paper.current?.querySelector<HTMLElement>('[data-translation-primary]:not(:disabled)') ??
          paper.current?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')
        const focusTarget = first ?? paper.current
        focusTarget?.focus()
      })
      return () => {
        cancelAnimationFrame(frame)
      }
    }
    return undefined
  }, [popup])
  if (!popup || !unit) {
    return null
  }
  const actions = translationActions(unit)
  const language = messages.galleryLanguages[popup.locale]
  const primary = actions.find((action) => action === 'approve' || action === 'promote')
  const secondary = actions.filter(
    (action) =>
      action === 'revoke_approval' ||
      action === 'request_retranslation' ||
      action === 'cancel_retranslation',
  )
  const saved = [
    ...(unit.freshness ? [[m.freshness, m[unit.freshness]]] : []),
    ...(unit.availability === 'available' && status?.label !== m.review
      ? [[m.approval, unit.approved ? m.approved : m.unreviewed]]
      : []),
    [m.aiConfiguration, unit.configuration_name ?? m.manualOnly],
    ...(unit.provider
      ? [
          [
            m.generationModel,
            [unit.provider.toLowerCase() === 'openai' ? 'OpenAI' : unit.provider, unit.model]
              .filter(Boolean)
              .join(' · '),
          ],
        ]
      : []),
    ...(unit.generated_at
      ? [
          [
            m.generatedAt,
            adminDateTimeFormatter({ timeZone: 'Europe/Stockholm' }).format(
              new Date(unit.generated_at),
            ),
          ],
        ]
      : []),
  ]
  return (
    <Popper
      open
      id={id}
      role="dialog"
      aria-label={`${language} · ${m.actions}`}
      anchorEl={popup.anchor}
      placement="bottom-start"
      sx={{ zIndex: (theme) => theme.zIndex.modal }}
      modifiers={[
        { name: 'offset', options: { offset: [0, 4] } },
        { name: 'preventOverflow', options: { padding: 12 } },
      ]}
    >
      <Paper
        ref={paper}
        tabIndex={-1}
        elevation={8}
        onPointerEnter={hovered}
        onPointerLeave={left}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            event.relatedTarget !== popup.anchor
          ) {
            close(false)
          }
        }}
        sx={{
          width: 'min(352px, calc(100vw - 24px))',
          boxSizing: 'border-box',
          maxHeight: 'calc(100dvh - 24px)',
          overflowY: 'auto',
          p: 2,
          overflowWrap: 'anywhere',
        }}
      >
        <Stack spacing={1.5}>
          <Box>
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
              <Typography fontWeight={500}>{language}</Typography>
              {unit.availability === 'available' && (
                <FormControlLabel
                  label={m.protected}
                  labelPlacement="start"
                  sx={{ m: 0, flexShrink: 0 }}
                  control={
                    <Switch
                      checked={unit.protected}
                      disabled={pending || unit.protection_locked}
                      onChange={(event) => {
                        onAction(event.target.checked ? 'protect' : 'remove_protection')
                      }}
                    />
                  }
                />
              )}
            </Stack>
            {status && (
              <Typography variant="body2" color={status.color ?? 'text.secondary'}>
                {status.label}
              </Typography>
            )}
          </Box>
          {primary && (
            <Button
              fullWidth
              data-translation-primary
              variant="contained"
              color="success"
              disabled={pending}
              startIcon={
                primary === 'approve' ? <IconCheck size={16} /> : <IconRefresh size={16} />
              }
              onClick={() => {
                onAction(primary)
              }}
              sx={{ justifyContent: 'flex-start' }}
            >
              {primary === 'approve' ? m.approveTranslation : m.promote}
            </Button>
          )}
          {secondary.length > 0 && (
            <Stack gap={0.75}>
              {secondary.map((action) => {
                const Icon = actionIcons[action]
                return (
                  <Button
                    key={action}
                    color="inherit"
                    fullWidth
                    variant="outlined"
                    disabled={pending}
                    startIcon={<Icon size={16} />}
                    onClick={() => {
                      onAction(action)
                    }}
                    sx={{ justifyContent: 'flex-start', borderColor: 'divider' }}
                  >
                    {m[action]}
                  </Button>
                )
              })}
            </Stack>
          )}
          <Box
            component="dl"
            sx={{
              m: 0,
              display: 'grid',
              rowGap: 0.5,
              columnGap: 1.5,
              gridTemplateColumns: 'max-content minmax(0, 1fr)',
            }}
          >
            {saved.map(([label, value]) => (
              <Box key={label} sx={{ display: 'contents' }}>
                <Typography component="dt" variant="caption" color="text.secondary">
                  {label}
                </Typography>
                <Typography component="dd" variant="caption" sx={{ m: 0, textAlign: 'end' }}>
                  {value}
                </Typography>
              </Box>
            ))}
          </Box>
        </Stack>
      </Paper>
    </Popper>
  )
}
