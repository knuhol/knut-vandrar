'use client'

import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  Alert,
  Box,
  Button,
  FormLabel,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material'
import { mergeSlotProps } from '@mui/material/utils'
import { IconEye, IconEyeOff } from '@tabler/icons-react'
import {
  EditingTextField,
  sameEditingTextField,
  type EditingTextFieldProps,
} from './EditingTextField'
import { EditorFieldRow } from './EditorFieldRow'
import { editorFieldGap, formColumnGap, formDimensions, pixels } from './adminFormLayout'
import { LanguageIndicator } from './LanguageIndicator'
import { DraftOwner } from './PersistenceControls'
import { useInitialAdminRead } from './AdminPage'
import { EditorSectionOpen } from './EditorSection'
import { useTranslationPoll } from './useTranslationPoll'
import { useTranslationNormalization } from './useTranslationNormalization'
import { useEditorEvent } from './useEditorEvent'
import { TranslationPopover, useTranslationPopover } from './TranslationPopover'
import { fieldChange } from '@/admin/persistence'
import type { TranslationGap } from '@/admin/editorStructure'
import { ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminTargetLocales } from '@/admin/locales'
import {
  readTranslation,
  isMarkdownField,
  isTranslationRequired,
  translationMessages as m,
  type CaptureTargetEdits,
  writeTranslation,
  type TargetLocale,
  type TranslationAction,
  type TranslationUnit,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'
import type { Locale } from '@/i18n/routing'

export const ManagedTranslationScope = createContext<{
  id: string
  onDirty: (field: string, dirty: boolean) => void
  onWrite?: (started: boolean) => void
  onSaved?: () => void
  onMissing?: (field: string, missing: TranslationGap | undefined) => void
  publicationIssue?: (
    owner: string,
    field: string,
    locale: string,
  ) => { invalid: boolean; message: string } | undefined
  register?: (field: string, save: CaptureTargetEdits | null, id: string) => void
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
    <Box sx={{ container: 'translationComparison / inline-size', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gap: formColumnGap,
          gridTemplateColumns: 'minmax(0, 1fr)',
          ...(visible && {
            [`@container translationComparison (min-width: ${pixels(2 * formDimensions.inputs.medium + formDimensions.gap)})`]:
              { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
          }),
        }}
      >
        {visible && (
          <Box key="source" sx={{ minWidth: 0 }}>
            {source}
          </Box>
        )}
        <Box key="target" sx={{ minWidth: 0 }}>
          {target}
        </Box>
      </Box>
    </Box>
  )
}

export const TranslationSourceText = memo(function TranslationSourceText({
  value,
  long,
}: {
  value: string
  long: boolean
}) {
  return (
    <Typography
      tabIndex={long ? 0 : undefined}
      aria-label={long ? m.source : undefined}
      sx={{
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        ...(long && { maxHeight: '20lh', overflowY: 'auto' }),
      }}
    >
      {value}
    </Typography>
  )
})

function missingTranslationUnit(item: TranslationUnit) {
  return item.availability === 'missing' && (item.locale_enabled || isTranslationRequired(item))
}

export function flagState(item?: TranslationUnit, anticipated = false) {
  if (item?.processing === 'failed') {
    return { label: item.failure || m.failed, color: 'error.main' }
  }
  if (item?.processing) {
    return { label: m[item.processing], color: 'primary.main', active: true }
  }
  if (item && missingTranslationUnit(item)) {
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
  const size = compact ? 28 : 'var(--admin-field-height)'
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
      title={popupId ? '' : label}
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

const englishFlag = <TranslationFlag locale="en" />
const noUnits: TranslationUnit[] = []

type TargetDraft = { text: string; baseline?: TranslationUnit }

type ManagedFieldProps = {
  field: string
  id: string
  label: string
  editor: EditingTextFieldProps & { value: string }
  long: boolean
  requiredLabel?: boolean
  maxLength?: number
  showLabel?: boolean
}

export function ManagedTranslationField({ editor, ...props }: ManagedFieldProps) {
  const onChange = useEditorEvent<Parameters<NonNullable<EditingTextFieldProps['onChange']>>, void>(
    (event) => editor.onChange?.(event),
  )
  return <ManagedField {...props} editor={{ ...editor, onChange }} />
}

function ManagedFieldContent({
  field,
  id,
  label,
  editor,
  long,
  requiredLabel,
  maxLength,
  showLabel = true,
}: ManagedFieldProps) {
  const sourceValue = editor.value
  const textRows = long ? { minRows: editor.minRows ?? 4, maxRows: editor.maxRows ?? 15 } : {}
  const scope = useContext(ManagedTranslationScope)
  const owner = useContext(DraftOwner)
  const [language, setLanguage] = useState<Locale>('en')
  const [visible, toggleSource] = useTranslationSourceVisibility()
  type Drafts = Partial<Record<TargetLocale, TargetDraft>>
  const [drafts, setDrafts] = useState<Drafts>({})
  const workingDrafts = useRef<Drafts>({})
  const updateDrafts = useCallback((update: (drafts: Drafts) => Drafts) => {
    const next = update(workingDrafts.current)
    workingDrafts.current = next
    setDrafts(next)
  }, [])
  const { menu, popupId, cancelClose, closeMenu, scheduleClose, openMenu } = useTranslationPopover()
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<TargetLocale>()
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const read = useCallback((signal: AbortSignal) => readTranslation(field, id, signal), [field, id])
  const openSection = useContext(EditorSectionOpen)
  const loaded = useTranslationPoll(id ? read : undefined, id, openSection)
  const { refresh, acknowledge } = loaded
  useInitialAdminRead({
    pending: openSection && Boolean(id) && !loaded.data && !loaded.error,
    error: openSection && loaded.error,
    retry: refresh,
  })
  const draftsDirty = Object.keys(drafts).length > 0
  const onDirty = scope?.onDirty
  useEffect(() => {
    onDirty?.(id + ':' + field, draftsDirty || pending)
  }, [onDirty, id, field, draftsDirty, drafts, pending])
  useEffect(() => {
    return () => onDirty?.(id + ':' + field, false)
  }, [onDirty, id, field])
  const savedUnits = loaded.data
  const units = savedUnits ?? noUnits
  const onWrite = scope?.onWrite
  const onSaved = scope?.onSaved
  const target = (locale: TargetLocale) => units.find((item) => item.locale === locale)
  const selection = menu && target(menu.locale)

  const savedSource = units[0]?.source ?? null
  const normalizedSource = useTranslationNormalization(field, sourceValue, savedSource)
  // The pending, server-normalized preview can refine whitespace handling without blocking edits.
  const draftHasSource = normalizedSource
    ? !normalizedSource.empty
    : /\P{White_Space}/u.test(sourceValue)
  const sourcePresent =
    sourceValue === (savedSource ?? '') ? Boolean(units[0]?.source_fingerprint) : draftHasSource
  const missingUnits = sourcePresent ? units.filter((unit) => missingTranslationUnit(unit)) : []
  const missingTranslation = missingUnits.some((unit) => isTranslationRequired(unit))
    ? 'required'
    : missingUnits.length > 0
      ? 'optional'
      : undefined
  const onMissing = scope?.onMissing
  useEffect(() => {
    onMissing?.(field, missingTranslation)
    return () => onMissing?.(field, undefined)
  }, [field, missingTranslation, onMissing])

  const save = useEditorEvent(
    async (locale: TargetLocale, action: TranslationAction, item?: TranslationUnit) => {
      if (!item || action === 'save' || lock.current) {
        return
      }
      lock.current = true
      onWrite?.(true)
      setPending(true)
      setError('')
      try {
        const result = await writeTranslation(item, action, null, owner)
        acknowledge((previous) => [
          ...(previous ?? []).filter((entry) => entry.locale !== locale),
          result,
        ])
        updateDrafts((old) => {
          const draft = old[locale]
          if (draft && draft.baseline?.target_revision === item.target_revision) {
            return { ...old, [locale]: { ...draft, baseline: result } }
          }
          return old
        })
        onSaved?.()
      } catch (error) {
        if (error instanceof ApiError && error.status === 412) {
          setConflict(locale)
          setError(m.conflict)
          refresh()
        } else {
          setError(error instanceof Error ? error.message : messages.saveFailed)
        }
      } finally {
        onWrite?.(false)
        lock.current = false
        setPending(false)
      }
    },
  )

  const capture = useEditorEvent<[], ReturnType<CaptureTargetEdits>>(() => {
    const entries = adminTargetLocales.flatMap((locale) => {
      const draft = workingDrafts.current[locale]
      return draft ? [{ locale, draft }] : []
    })
    return {
      inputs: entries.map(({ draft }) => ({ field_type: field, value: draft.text })),
      async prepare(normalized) {
        if (normalized.length !== entries.length) {
          throw new Error(messages.saveFailed)
        }
        const changes = []
        for (const [index, { locale, draft }] of entries.entries()) {
          const baseline = draft.baseline
          const current = target(locale)
          if (
            conflict === locale ||
            baseline?.target_revision !== current?.target_revision ||
            baseline?.source_revision !== current?.source_revision
          ) {
            setConflict(locale)
            refresh()
            throw new Error(m.conflict)
          }
          const value = normalized[index]
          const confirmed = baseline?.protected && value.empty
          if (confirmed && !(await confirmAdmin('delete', m.removeTargetPrompt))) {
            throw new Error(m.removalCancelled)
          }
          changes.push({
            field_type: field,
            locale,
            source_revision: baseline?.source_revision ?? null,
            source_fingerprint: baseline?.source_fingerprint ?? null,
            target_revision: baseline?.target_revision ?? null,
            text: value.value,
            confirm_protected_removal: Boolean(confirmed),
          })
        }
        return changes
      },
      accept(saved) {
        const updates = saved.filter((unit) => unit.field_type === field)
        acknowledge((previous) => [
          ...(previous ?? []).filter(
            (unit) => !updates.some((next) => next.locale === unit.locale),
          ),
          ...updates,
        ])
        updateDrafts((old) => {
          const next = { ...old }
          for (const { locale, draft } of entries) {
            const baseline = updates.find((unit) => unit.locale === locale)
            if (!baseline || !next[locale]) {
              continue
            }
            if (next[locale].text === draft.text) {
              delete next[locale]
            } else {
              next[locale] = { ...next[locale], baseline }
            }
          }
          return next
        })
        setConflict(undefined)
        setError('')
      },
    }
  })
  const register = scope?.register
  useLayoutEffect(() => {
    if (!register) {
      return
    }
    register(field, capture, id)
    return () => {
      register(field, null, id)
    }
  }, [register, field, capture, id])

  function input(locale: TargetLocale, languageFlag?: ReactNode) {
    const unit = target(locale)
    const draft = drafts[locale]
    const issue = scope?.publicationIssue?.(id, field, locale)
    const missing =
      !issue?.invalid && (Boolean(issue) || (sourcePresent && unit && missingTranslationUnit(unit)))
    return (
      <EditingTextField
        key={locale}
        {...fieldChange(draft?.text ?? unit?.target ?? '', unit?.target ?? '')}
        data-admin-field-missing={missing || undefined}
        error={issue?.invalid}
        helperText={
          issue?.message ||
          (missing ? (isTranslationRequired(unit) ? m.requiredMissing : m.missing) : undefined)
        }
        fullWidth
        languageFlag={languageFlag}
        multiline={long}
        markdown={long && isMarkdownField(field)}
        {...textRows}
        value={draft?.text ?? unit?.target ?? ''}
        disabled={!sourcePresent || Boolean(id && !unit)}
        slotProps={{
          htmlInput: {
            'aria-label': `${label} · ${messages.galleryLanguages[locale]}`,
            'aria-required': isTranslationRequired(unit) || undefined,
            lang: locale,
            maxLength,
          },
        }}
        onChange={(event) => {
          setError('')
          const value = event.target.value
          updateDrafts((before) => {
            const next = { ...before }
            const context = before[locale]?.baseline || unit
            if (value === (context?.target ?? '')) {
              delete next[locale]
            } else {
              next[locale] = { text: value, baseline: context }
            }
            return next
          })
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
    updateDrafts((old) => {
      const next = { ...old }
      const draft = next[conflict]
      if (useSaved || draft?.text === (latest.target ?? '')) {
        delete next[conflict]
      } else if (draft) {
        next[conflict] = { ...draft, baseline: latest }
      }
      return next
    })
    setConflict(undefined)
    setError('')
  }

  const anticipatedLocales = units
    .filter(
      (unit) =>
        !owner &&
        unit.target &&
        unit.freshness === 'current' &&
        sourcePresent &&
        normalizedSource?.changed === true,
    )
    .map((unit) => unit.locale)
    .join(' ')
  const popupLocale = menu?.locale
  const targetFlags = useMemo(
    () =>
      adminTargetLocales.map((locale) => {
        const unit = units.find((item) => item.locale === locale)
        return (
          <TranslationFlag
            key={locale}
            locale={locale}
            item={unit}
            anticipated={anticipatedLocales.includes(locale)}
            selected={long ? locale === language : undefined}
            onSelect={
              long
                ? () => {
                    setLanguage(locale)
                  }
                : undefined
            }
            popupId={popupLocale === locale ? popupId : undefined}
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
      }),
    [units, anticipatedLocales, long, language, popupLocale, popupId, openMenu, scheduleClose],
  )

  const sourceEditor = (
    <EditingTextField
      {...editor}
      fullWidth
      languageFlag={long ? undefined : englishFlag}
      {...textRows}
      slotProps={{
        ...editor.slotProps,
        htmlInput: mergeSlotProps(editor.slotProps?.htmlInput, {
          'aria-required': requiredLabel || undefined,
        }),
      }}
    />
  )

  return (
    <Stack gap={0.75} sx={{ minWidth: 0, width: '100%' }}>
      {long ? (
        <>
          <Stack direction="row" justifyContent="space-between" gap={1} alignItems="center">
            {showLabel && (
              <FormLabel component="span" required={requiredLabel}>
                {label}
              </FormLabel>
            )}
            <Stack direction="row" gap={0.5} alignItems="center" sx={{ ml: 'auto' }}>
              <Tooltip title={visible ? m.hideSource : m.showSource}>
                <IconButton
                  aria-label={visible ? m.hideSource : m.showSource}
                  onClick={toggleSource}
                  size="small"
                  sx={{ visibility: language === 'en' ? 'hidden' : 'visible' }}
                >
                  {visible ? <IconEyeOff size={17} /> : <IconEye size={17} />}
                </IconButton>
              </Tooltip>
              <TranslationFlag
                locale="en"
                selected={language === 'en'}
                onSelect={() => {
                  setLanguage('en')
                  closeMenu(false)
                }}
              />
              {targetFlags}
            </Stack>
          </Stack>
          {language === 'en' ? (
            sourceEditor
          ) : (
            <TranslationComparison
              visible={visible}
              source={
                <Stack gap={0.5}>
                  <Typography variant="body2" color="text.secondary">
                    {m.source}
                  </Typography>
                  <TranslationSourceText value={sourceValue} long />
                </Stack>
              }
              target={
                <Stack gap={0.5}>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    data-required-label={isTranslationRequired(target(language)) || undefined}
                  >
                    {m.languageTranslation.replace(
                      '{language}',
                      messages.galleryLanguages[language],
                    )}
                  </Typography>
                  {input(language)}
                </Stack>
              }
            />
          )}
        </>
      ) : (
        <EditorFieldRow>
          <Box data-editor-control>
            <FormLabel
              component="span"
              data-editor-label
              required={requiredLabel || units.some((unit) => isTranslationRequired(unit))}
            >
              {label}
            </FormLabel>
            <Stack data-editor-input gap={editorFieldGap}>
              {sourceEditor}
              {adminTargetLocales.map((locale, index) => input(locale, targetFlags[index]))}
            </Stack>
          </Box>
        </EditorFieldRow>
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
        status={
          selection
            ? flagState(selection, anticipatedLocales.includes(selection.locale))
            : undefined
        }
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

function sameManagedField(previous: ManagedFieldProps, next: ManagedFieldProps) {
  const { editor: oldEditor, ...oldField } = previous
  const { editor, ...field } = next
  return (
    Object.keys(field).every(
      (key) => oldField[key as keyof typeof field] === field[key as keyof typeof field],
    ) && sameEditingTextField(oldEditor, editor)
  )
}

const ManagedField = memo(ManagedFieldContent, sameManagedField)
