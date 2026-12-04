'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Alert, Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { Eye, EyeOff } from 'lucide-react'
import { AdminMarkdownPreview } from './AdminMarkdownPreview'
import { EditingTextField } from './HikeWorkspace/EditingTextField'
import { LanguageIndicator } from './LanguageIndicator'
import { DraftOwner } from './PersistenceControls'
import { useEditorRead } from './useEditorRead'
import { TranslationPopover, useTranslationPopover } from './TranslationPopover'
import { ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import {
  readTranslation,
  isMarkdownField,
  targetLocales,
  translationChanged,
  translationMessages as m,
  writeTranslation,
  type TargetLocale,
  type TranslationAction,
  type TranslationUnit,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'
import type { Locale } from '@/i18n/routing'

export type SaveTargetFields = (
  acknowledgedOwner?: string,
  acknowledgedSource?: string,
) => Promise<boolean>

export const ManagedTranslationScope = createContext<{
  id: string
  onDirty: (field: string, dirty: boolean) => void
  onWrite?: (started: boolean) => void
  onSaved?: () => void
  onRequired?: (field: string, missing: boolean) => void
  register?: (field: string, save: SaveTargetFields | null) => void
} | null>(null)

const sourcePreference = 'admin-translations-show-source'

const sourcePreferenceChanged = 'admin-translation-source-visibility'
let inMemorySourcePreference = true

function sourceVisible() {
  try {
    return window.localStorage.getItem(sourcePreference) !== 'false'
  } catch {
    return inMemorySourcePreference
  }
}

function subscribeToSourceVisibility(update: () => void) {
  window.addEventListener(sourcePreferenceChanged, update)
  window.addEventListener('storage', update)
  return () => {
    window.removeEventListener(sourcePreferenceChanged, update)
    window.removeEventListener('storage', update)
  }
}

export function useTranslationSourceVisibility() {
  const visible = useSyncExternalStore(subscribeToSourceVisibility, sourceVisible, () => true)
  function toggle() {
    inMemorySourcePreference = !visible
    try {
      window.localStorage.setItem(sourcePreference, String(!visible))
    } catch {
      // Keep the current preference available when storage is disabled.
    }
    window.dispatchEvent(new Event(sourcePreferenceChanged))
  }
  return [visible, toggle] as const
}

export function TranslationComparison({
  source,
  target,
  visible,
}: {
  source: ReactNode
  target: ReactNode
  visible: boolean
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        minWidth: 0,
        gridTemplateColumns: {
          xs: 'minmax(0, 1fr)',
          lg: visible ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
        },
      }}
    >
      {visible && <Box sx={{ minWidth: 0 }}>{source}</Box>}
      <Box sx={{ minWidth: 0 }}>{target}</Box>
    </Box>
  )
}

export function flagState(item?: TranslationUnit, anticipated = false) {
  if (item?.processing === 'failed') {
    return { label: item.failure || m.failed, color: 'error.main' }
  }
  if (item?.processing) {
    return { label: m[item.processing], color: 'primary.main', active: true }
  }
  if (item?.availability === 'missing') {
    return {
      label: item.missing_policy === 'required' ? m.requiredMissing : m.missing,
      color: 'warning.main',
    }
  }
  if (item?.retranslation_requested) {
    return { label: m.retranslationRequested, color: 'warning.main' }
  }
  if (item?.freshness === 'outdated') {
    return { label: m.outdated, color: 'warning.main' }
  }
  if (anticipated) {
    return { label: m.anticipatedOutdated, color: 'warning.main', dashed: true }
  }
  if (item?.availability === 'available' && !item.approved) {
    return { label: m.review, color: 'info.main' }
  }
  return undefined
}

export function TranslationFlag({
  locale,
  item,
  anticipated,
  selected,
  popupId,
  compact = false,
  onSelect,
  onOpen,
  onLeave,
}: {
  locale: Locale
  item?: TranslationUnit
  anticipated?: boolean
  selected?: boolean
  popupId?: string
  compact?: boolean
  onSelect?: () => void
  onOpen?: (anchor: HTMLButtonElement, focus: boolean) => void
  onLeave?: () => void
}) {
  const press = useRef<{ x: number; y: number; time: number } | undefined>(undefined)
  const suppressClick = useRef(false)
  const lastPointer = useRef('')
  const cancel = useCallback(() => {
    if (press.current) {
      window.clearTimeout(press.current.time)
      press.current = undefined
    }
  }, [])
  useEffect(() => cancel, [cancel])
  const status = flagState(item, anticipated)
  const label = [messages.galleryLanguages[locale], status?.label].filter(Boolean).join(' · ')
  const artwork = (
    <Box
      sx={{
        display: 'grid',
        placeItems: 'center',
        width: 23,
        height: 23,
        borderRadius: '50%',
        outline: status ? `2px ${status.dashed ? 'dashed' : 'solid'}` : undefined,
        outlineColor: status?.color,
        '& > span': { m: 0 },
        ...(status?.active
          ? {
              animation: 'translationProcessing 1.4s ease-in-out infinite',
              '@keyframes translationProcessing': { '50%': { opacity: 0.45 } },
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }
          : {}),
      }}
    >
      <LanguageIndicator locale={locale} tooltip={!(onSelect || onOpen)} />
    </Box>
  )
  const size = compact ? 28 : 40
  const frame = {
    display: 'grid',
    placeItems: 'center',
    width: size,
    height: size,
    flex: 'none',
    boxSizing: 'border-box',
    borderBottom: '2px solid',
    borderColor: selected ? 'primary.main' : 'transparent',
  } as const
  if (!onSelect && !onOpen) {
    return <Box sx={frame}>{artwork}</Box>
  }
  function hold(event: PointerEvent<HTMLButtonElement>) {
    lastPointer.current = event.pointerType
    suppressClick.current = false
    if (!onOpen || !['touch', 'pen'].includes(event.pointerType)) {
      return
    }
    const anchor = event.currentTarget
    press.current = {
      x: event.clientX,
      y: event.clientY,
      time: window.setTimeout(() => {
        suppressClick.current = true
        onOpen(anchor, true)
      }, 500),
    }
  }
  return (
    <Tooltip
      title={label}
      disableTouchListener
      disableHoverListener={Boolean(onOpen)}
      disableFocusListener={Boolean(popupId)}
    >
      <IconButton
        aria-label={label}
        aria-pressed={selected}
        aria-haspopup={onOpen ? 'dialog' : undefined}
        aria-controls={popupId}
        aria-expanded={onOpen ? Boolean(popupId) : undefined}
        onPointerDown={hold}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerMove={(event) => {
          if (
            press.current &&
            Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10
          ) {
            cancel()
          }
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') {
            onOpen?.(event.currentTarget, false)
          }
        }}
        onPointerLeave={(event) => {
          cancel()
          if (event.pointerType === 'mouse') {
            onLeave?.()
          }
        }}
        onContextMenu={(event) => {
          if (onOpen && ['touch', 'pen'].includes(lastPointer.current)) {
            event.preventDefault()
          }
        }}
        onKeyDown={(event) => {
          if (onOpen && (event.key === 'ArrowDown' || (event.shiftKey && event.key === 'Enter'))) {
            event.preventDefault()
            onOpen(event.currentTarget, true)
          }
        }}
        onClick={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false
            return
          }
          if (onSelect) {
            onSelect()
          } else {
            onOpen?.(event.currentTarget, true)
          }
        }}
        size="small"
        sx={{ ...frame, borderRadius: 0, p: 0 }}
      >
        {artwork}
      </IconButton>
    </Tooltip>
  )
}

type TargetDraft = { text: string; sourceAtEdit: string; baseline?: TranslationUnit }

export function ManagedTranslationField({
  field,
  id,
  label,
  editor,
  sourceValue,
  long,
  maxLength,
  showLabel = true,
}: {
  field: string
  id: string
  label: string
  editor: ReactNode
  sourceValue: string
  long: boolean
  maxLength?: number
  showLabel?: boolean
}) {
  const scope = useContext(ManagedTranslationScope)
  const owner = useContext(DraftOwner)
  const [language, setLanguage] = useState<Locale>('en')
  const [visible, toggleSource] = useTranslationSourceVisibility()
  const [drafts, setDrafts] = useState<Partial<Record<TargetLocale, TargetDraft>>>({})
  const { menu, popupId, cancelClose, closeMenu, scheduleClose, openMenu } = useTranslationPopover()
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<TargetLocale>()
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const read = useCallback((signal: AbortSignal) => readTranslation(field, id, signal), [field, id])
  const loaded = useEditorRead(id ? read : undefined)
  const refresh = useRef(loaded.refresh)
  useEffect(() => {
    refresh.current = loaded.refresh
  }, [loaded.refresh])
  const draftsDirty = Object.keys(drafts).length > 0
  const onDirty = scope?.onDirty
  useEffect(() => {
    onDirty?.(id + ':' + field, draftsDirty || pending)
    return () => onDirty?.(id + ':' + field, false)
  }, [onDirty, id, field, draftsDirty, pending])
  useEffect(() => {
    if (!id) {
      return
    }
    const timer = window.setInterval(() => {
      refresh.current()
    }, 5000)
    function changed(event: Event) {
      const updated = (event as CustomEvent<{ owner: string } | undefined>).detail?.owner
      if (updated === id) {
        refresh.current()
      }
    }
    window.addEventListener(translationChanged, changed)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(translationChanged, changed)
    }
  }, [id])
  const savedUnits = loaded.data
  const units = savedUnits || []
  const requiredMissing = units.some(
    (unit) => unit.missing_policy === 'required' && unit.availability === 'missing',
  )
  const onRequired = scope?.onRequired
  useEffect(() => {
    onRequired?.(field, requiredMissing)
  }, [field, requiredMissing, onRequired])
  const onWrite = scope?.onWrite
  const onSaved = scope?.onSaved
  const target = (locale: TargetLocale) => units.find((item) => item.locale === locale)
  const selection = menu && target(menu.locale)

  const save = useCallback(
    async (
      locale: TargetLocale,
      action: TranslationAction,
      item?: TranslationUnit,
      acknowledgedOwner?: string,
      acknowledgedSource?: string,
    ) => {
      if (lock.current) {
        return false
      }
      const draft = drafts[locale]
      if (
        action === 'save' &&
        (!draft ||
          conflict === locale ||
          savedUnits?.some((unit) => unit.locale === locale && unit.protection_locked))
      ) {
        return false
      }
      let unit = action === 'save' ? draft?.baseline : item
      const ownerId = acknowledgedOwner || id
      if (!ownerId) {
        return false
      }
      lock.current = true
      onWrite?.(true)
      setPending(true)
      setError('')
      try {
        if (draft && action === 'save' && (acknowledgedOwner || !unit)) {
          const latest = (await readTranslation(field, ownerId)).find(
            (candidate) => candidate.locale === locale,
          )
          if (!latest || latest.target_revision !== (unit?.target_revision ?? null)) {
            setConflict(locale)
            setError(m.conflict)
            refresh.current()
            return false
          }
          if ((latest.source ?? '') !== (acknowledgedSource ?? draft.sourceAtEdit)) {
            setConflict(locale)
            setError(m.saveSourceFirst)
            refresh.current()
            return false
          }
          unit = latest
        }
        if (
          !unit ||
          (action === 'save' && (unit.source ?? '') !== (acknowledgedSource ?? sourceValue))
        ) {
          setError(m.saveSourceFirst)
          if (draft) {
            setConflict(locale)
          }
          refresh.current()
          return false
        }
        let confirmed = false
        if (action === 'save' && unit.protected && !draft?.text.trim()) {
          confirmed = await confirmAdmin('delete', m.removeTargetPrompt)
          if (!confirmed) {
            return false
          }
        }
        const submitted = unit
        const result = await writeTranslation(
          submitted,
          action,
          action === 'save' ? (draft?.text ?? null) : null,
          owner,
          confirmed,
        )
        if (action === 'save') {
          setDrafts((old) => {
            const next = { ...old }
            if (next[locale]?.text === draft?.text) {
              delete next[locale]
            } else if (next[locale]) {
              next[locale] = { ...next[locale], baseline: result }
            }
            return next
          })
        } else {
          setDrafts((old) => {
            const pendingDraft = old[locale]
            const baseline = pendingDraft?.baseline
            if (
              !pendingDraft ||
              !baseline ||
              baseline.target_revision !== submitted.target_revision ||
              baseline.source_revision !== result.source_revision ||
              baseline.source_fingerprint !== result.source_fingerprint ||
              baseline.target !== result.target
            ) {
              return old
            }
            return { ...old, [locale]: { ...pendingDraft, baseline: result } }
          })
        }
        if (action === 'save') {
          onSaved?.()
        }
        return true
      } catch (error) {
        if (error instanceof ApiError && error.status === 412) {
          if (draft) {
            setConflict(locale)
          }
          setError(m.conflict)
          refresh.current()
          onSaved?.()
        } else {
          setError(error instanceof Error ? error.message : messages.saveFailed)
        }
        return false
      } finally {
        onWrite?.(false)
        lock.current = false
        setPending(false)
      }
    },
    [drafts, conflict, savedUnits, sourceValue, owner, id, field, onWrite, onSaved],
  )

  const register = scope?.register
  useEffect(() => {
    if (!register || !draftsDirty) {
      return
    }
    register(field, async (acknowledgedOwner, acknowledgedSource) => {
      for (const locale of targetLocales) {
        if (
          drafts[locale] &&
          !(await save(locale, 'save', undefined, acknowledgedOwner, acknowledgedSource))
        ) {
          return false
        }
      }
      return true
    })
    return () => {
      register(field, null)
    }
  }, [register, draftsDirty, field, drafts, save])

  const autosaveLocale = targetLocales.find((locale) => {
    const draft = drafts[locale]
    const latest = target(locale)
    return (
      draft &&
      latest &&
      conflict !== locale &&
      !latest.protection_locked &&
      (latest.source ?? '') === sourceValue &&
      latest.target_revision === (draft.baseline?.target_revision ?? null) &&
      draft.sourceAtEdit === sourceValue
    )
  })
  useEffect(() => {
    if (!owner || !id || pending || (error && !conflict) || !autosaveLocale) {
      return
    }
    const timer = window.setTimeout(() => {
      void save(autosaveLocale, 'save', undefined, id)
    }, 800)
    return () => {
      window.clearTimeout(timer)
    }
  }, [owner, id, pending, conflict, error, autosaveLocale, save])

  function input(locale: TargetLocale) {
    const unit = target(locale)
    const draft = drafts[locale]
    return (
      <EditingTextField
        fullWidth
        multiline={long}
        minRows={long ? 4 : undefined}
        value={draft?.text ?? unit?.target ?? ''}
        disabled={!sourceValue.trim() || Boolean(id && !unit)}
        slotProps={{
          htmlInput: {
            'aria-label': `${label} · ${messages.galleryLanguages[locale]}`,
            lang: locale,
            maxLength,
          },
        }}
        onChange={(event) => {
          setError('')
          const value = event.target.value
          setDrafts((before) => {
            const next = { ...before }
            const context = before[locale]?.baseline || unit
            if (value === (context?.target ?? '')) {
              delete next[locale]
            } else {
              next[locale] = { text: value, baseline: context, sourceAtEdit: sourceValue }
            }
            return next
          })
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && draft) {
            event.preventDefault()
            event.stopPropagation()
            void save(locale, 'save')
          }
        }}
      />
    )
  }

  function resolve(useSaved: boolean) {
    if (!conflict) {
      return
    }
    const latest = target(conflict)
    if (!latest || loaded.refreshing) {
      return
    }
    setDrafts((old) => {
      const next = { ...old }
      const draft = next[conflict]
      if (useSaved || draft?.text === (latest.target ?? '')) {
        delete next[conflict]
      } else if (draft) {
        next[conflict] = { ...draft, baseline: latest, sourceAtEdit: latest.source ?? '' }
      }
      return next
    })
    setConflict(undefined)
    setError('')
  }

  function anticipated(locale: TargetLocale) {
    const unit = target(locale)
    return Boolean(
      !owner &&
      unit?.target &&
      unit.freshness === 'current' &&
      sourceValue.trim() &&
      (unit.source ?? '') !== sourceValue,
    )
  }

  function flag(locale: TargetLocale, selected?: boolean, onSelect?: () => void) {
    const unit = target(locale)
    return (
      <TranslationFlag
        key={locale}
        locale={locale}
        item={unit}
        anticipated={anticipated(locale)}
        selected={selected}
        onSelect={onSelect}
        popupId={menu?.locale === locale ? popupId : undefined}
        onOpen={
          unit
            ? (anchor, focus) => {
                openMenu(anchor, locale, focus)
              }
            : undefined
        }
        onLeave={scheduleClose}
      />
    )
  }

  return (
    <Stack gap={0.75} sx={{ minWidth: 0, width: '100%' }}>
      {long ? (
        <>
          <Stack direction="row" justifyContent="space-between" gap={1} alignItems="center">
            {showLabel && (
              <Typography component="span" variant="body2">
                {label}
              </Typography>
            )}
            <Stack direction="row" gap={0.5} alignItems="center" sx={{ ml: 'auto' }}>
              <TranslationFlag
                locale="en"
                selected={language === 'en'}
                onSelect={() => {
                  setLanguage('en')
                  closeMenu(false)
                }}
              />
              {targetLocales.map((locale) =>
                flag(locale, locale === language, () => {
                  setLanguage(locale)
                }),
              )}
              {language !== 'en' && (
                <Tooltip title={visible ? m.hideSource : m.showSource}>
                  <IconButton
                    aria-label={visible ? m.hideSource : m.showSource}
                    onClick={toggleSource}
                    size="small"
                  >
                    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                  </IconButton>
                </Tooltip>
              )}
            </Stack>
          </Stack>
          {language === 'en' ? (
            editor
          ) : (
            <TranslationComparison
              visible={visible}
              source={
                <Stack gap={0.5}>
                  <Typography variant="body2" color="text.secondary">
                    {m.source}
                  </Typography>
                  <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {sourceValue}
                  </Typography>
                </Stack>
              }
              target={
                <Stack gap={0.5}>
                  <Typography variant="body2" color="text.secondary">
                    {m.languageTranslation.replace(
                      '{language}',
                      messages.galleryLanguages[language],
                    )}
                  </Typography>
                  {input(language)}
                  {isMarkdownField(field) && (
                    <AdminMarkdownPreview
                      key={language}
                      value={drafts[language]?.text ?? target(language)?.target ?? ''}
                    />
                  )}
                </Stack>
              }
            />
          )}
        </>
      ) : (
        <Box
          sx={{
            display: 'grid',
            columnGap: 1.5,
            rowGap: 0.5,
            gridTemplateColumns: { xs: '1fr', sm: 'minmax(68px, 0.22fr) minmax(0, 1fr)' },
          }}
        >
          <Typography component="span" variant="body2" sx={{ pt: { sm: 1 } }}>
            {label}
          </Typography>
          <Stack gap={0.5}>
            <Stack direction="row" gap={0.5} alignItems="flex-start">
              <TranslationFlag locale="en" />
              {editor}
            </Stack>
            {targetLocales.map((locale) => (
              <Stack key={locale} direction="row" gap={0.5} alignItems="flex-start">
                {flag(locale)}
                {input(locale)}
              </Stack>
            ))}
          </Stack>
        </Box>
      )}
      {(error || loaded.error) && <Alert severity="error">{error || loaded.error}</Alert>}
      {conflict && (
        <Stack direction="row" gap={1}>
          <Button
            onClick={() => {
              resolve(false)
            }}
            disabled={loaded.refreshing}
          >
            {m.keepInput}
          </Button>
          <Button
            onClick={() => {
              resolve(true)
            }}
            disabled={loaded.refreshing}
          >
            {m.useSaved}
          </Button>
        </Stack>
      )}
      <TranslationPopover
        popup={menu}
        id={popupId}
        unit={selection}
        pending={pending}
        status={selection ? flagState(selection, anticipated(selection.locale)) : undefined}
        close={closeMenu}
        hovered={cancelClose}
        left={scheduleClose}
        onAction={(action) => {
          if (selection) {
            void save(selection.locale, action, selection)
          }
        }}
      />
    </Stack>
  )
}
