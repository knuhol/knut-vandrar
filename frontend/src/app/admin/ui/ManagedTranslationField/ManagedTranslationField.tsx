'use client'

import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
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
  MenuItem,
  TextField,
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
} from '../EditingTextField/EditingTextField'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'

import { LanguageIndicator } from '../LanguageIndicator/LanguageIndicator'
import { DraftOwner } from '../PersistenceControls/PersistenceControls'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { EditorSectionOpen } from '../EditorSection/EditorSection'
import { useTranslationPoll } from '../useTranslationPoll'
import { useTranslationNormalization } from '../useTranslationNormalization'
import { useEditorEvent } from '../useEditorEvent'
import { TranslationPopover, useTranslationPopover } from '../TranslationPopover/TranslationPopover'
import styles from './ManagedTranslationField.module.scss'
import { fieldChange } from '@/admin/persistence'
import type { TranslationGap } from '@/admin/editorStructure'
import { ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { adminLocales, adminTargetLocales, EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import {
  readTranslation,
  isMarkdownField,
  translationMessages as m,
  type CaptureTargetEdits,
  writeTranslation,
  type TargetLocale,
  type TranslationAction,
  type TranslationUnit,
} from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'
import type { Locale } from '@/i18n/routing'

export const SeparateTranslationRows = createContext(false)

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

const SOURCE_PREFERENCE = 'admin-translations-show-source'

const SOURCE_PREFERENCE_CHANGED = 'admin-translation-source-visibility'
let inMemorySourcePreference = true

function sourceVisible() {
  try {
    return window.localStorage.getItem(SOURCE_PREFERENCE) !== 'false'
  } catch {
    return inMemorySourcePreference
  }
}

function subscribeToSourceVisibility(update: () => void) {
  window.addEventListener(SOURCE_PREFERENCE_CHANGED, update)
  window.addEventListener('storage', update)

  return () => {
    window.removeEventListener(SOURCE_PREFERENCE_CHANGED, update)
    window.removeEventListener('storage', update)
  }
}

export function useTranslationSourceVisibility() {
  const visible = useSyncExternalStore(subscribeToSourceVisibility, sourceVisible, () => true)
  function toggle() {
    inMemorySourcePreference = !visible
    try {
      window.localStorage.setItem(SOURCE_PREFERENCE, String(!visible))
    } catch {
      // Keep the current preference available when storage is disabled.
    }
    window.dispatchEvent(new Event(SOURCE_PREFERENCE_CHANGED))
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
    <Box className={styles.container}>
      <Box className={styles.columns} data-visible={visible || undefined}>
        {visible && (
          <Box key="source" className={styles.field}>
            {source}
          </Box>
        )}
        <Box key="target" className={styles.field}>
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
      className={styles.reading}
      data-long={long || undefined}
    >
      {value}
    </Typography>
  )
})

function missingTranslationLabel({
  publication_required = true,
}: {
  publication_required?: boolean
}) {
  return publication_required ? m.requiredMissing : m.missing
}

export function flagState(
  item?: TranslationUnit,
  anticipated = false,
  missing = item?.availability === 'missing',
) {
  if (item?.processing === 'failed') {
    return { label: item.failure || m.failed, color: 'var(--mui-palette-error-main)' }
  }
  if (item?.processing) {
    return { label: m[item.processing], color: 'var(--mui-palette-primary-main)', active: true }
  }
  if (item && missing) {
    return {
      label: missingTranslationLabel(item),
      color: 'var(--mui-palette-warning-main)',
    }
  }
  if (item?.source_review_required) {
    return { label: m.sourceReviewRequired, color: 'var(--mui-palette-warning-main)' }
  }
  if (item?.retranslation_requested) {
    return { label: m.retranslationRequested, color: 'var(--mui-palette-warning-main)' }
  }
  if (item?.freshness === 'outdated') {
    return { label: m.outdated, color: 'var(--mui-palette-warning-main)' }
  }
  if (anticipated) {
    return { label: m.anticipatedOutdated, color: 'var(--mui-palette-warning-main)', dashed: true }
  }
  if (item?.availability === 'available' && !item.approved) {
    return { label: m.review, color: 'var(--mui-palette-info-main)' }
  }

  return undefined
}

export function TranslationFlag({
  locale,
  item,
  anticipated,
  missing,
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
  missing?: boolean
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
  const status = flagState(item, anticipated, missing)
  const label = [messages.galleryLanguages[locale], status?.label].filter(Boolean).join(' · ')
  const artwork = (
    <Box
      className={styles.flag}
      data-active={status?.active || undefined}
      data-outline={status && (status.dashed ? 'dashed' : 'solid')}
      style={{ '--admin-flag-color': status?.color }}
    >
      <LanguageIndicator locale={locale} tooltip={!(onSelect || onOpen)} />
    </Box>
  )
  if (!onSelect && !onOpen) {
    return (
      <Box
        className={styles.frame}
        data-compact={compact || undefined}
        data-selected={selected || undefined}
      >
        {artwork}
      </Box>
    )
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
        className={styles.flagButton}
        data-compact={compact || undefined}
        data-selected={selected || undefined}
      >
        {artwork}
      </IconButton>
    </Tooltip>
  )
}

const sourceFlag = <TranslationFlag locale={EDITORIAL_SOURCE_LOCALE} />
const noUnits: TranslationUnit[] = []

type ArticleSource = 'en' | 'cs' | 'unknown'
type TargetDraft = { text: string; baseline?: TranslationUnit; articleSource?: ArticleSource }

type ManagedFieldProps = {
  sourceId?: string | null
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
  sourceId,
  field,
  id,
  label,
  editor,
  long,
  requiredLabel,
  maxLength,
  showLabel = true,
}: ManagedFieldProps) {
  const separateRows = useContext(SeparateTranslationRows)
  const sourceValue = editor.value
  const optionalLocality = field === 'hike.hiking_locality'
  const textRows = long ? { minRows: editor.minRows ?? 4, maxRows: editor.maxRows ?? 15 } : {}
  const scope = useContext(ManagedTranslationScope)
  const owner = useContext(DraftOwner)
  const [language, setLanguage] = useState<Locale>(EDITORIAL_SOURCE_LOCALE)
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
  const read = useCallback(
    (signal: AbortSignal) => readTranslation(field, id, signal, sourceId),
    [field, id, sourceId],
  )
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
  function targetText(unit: TranslationUnit) {
    return (drafts[unit.locale]?.text ?? unit.target)?.trim()
  }

  function targetMissing(unit: TranslationUnit) {
    return sourcePresent && !targetText(unit)
  }

  let missingTranslation: TranslationGap | undefined
  if (sourcePresent) {
    if (units.some((unit) => targetMissing(unit))) {
      missingTranslation = 'target'
    }
  } else if (!optionalLocality && units.some((unit) => targetText(unit))) {
    missingTranslation = 'source'
  }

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
        const result = await writeTranslation(item, action, null, owner, false, sourceId)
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
            article_source: draft.articleSource,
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
            if (
              next[locale].text === draft.text &&
              next[locale].articleSource === draft.articleSource
            ) {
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
    const translationHint = unit && targetMissing(unit) ? missingTranslationLabel(unit) : undefined
    const missing = !issue?.invalid && Boolean(issue || translationHint)
    const savedOrigin =
      draft?.text !== undefined && draft.text !== unit?.target
        ? 'unknown'
        : (unit?.article_source ?? 'unknown')

    return (
      <Stack key={locale} spacing={1}>
        <EditingTextField
          {...fieldChange(draft?.text ?? unit?.target ?? '', unit?.target ?? '')}
          data-admin-field-missing={missing || undefined}
          error={issue?.invalid}
          helperText={issue?.message || translationHint}
          fullWidth
          lineHeightFlag={separateRows && !optionalLocality}
          languageFlag={languageFlag}
          multiline={!optionalLocality}
          markdown={long && isMarkdownField(field)}
          minRows={textRows.minRows}
          value={draft?.text ?? unit?.target ?? ''}
          disabled={!sourcePresent || Boolean(id && !unit)}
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
            updateDrafts((before) => {
              const next = { ...before }
              const context = before[locale]?.baseline || unit
              if (value === (context?.target ?? '') && !next[locale]?.articleSource) {
                delete next[locale]
              } else {
                next[locale] = { ...before[locale], text: value, baseline: context }
              }

              return next
            })
          }}
        />
        {field === 'hike.description_markdown' && (draft?.text ?? unit?.target)?.trim() && (
          <TextField
            select
            size="small"
            label={m.articleSource}
            disabled={!sourcePresent || Boolean(id && !unit)}
            value={draft?.articleSource ?? savedOrigin}
            onChange={(event) => {
              const articleSource = event.target.value as ArticleSource
              updateDrafts((before) => {
                const existing = before[locale]
                return {
                  ...before,
                  [locale]: {
                    text: existing?.text ?? unit?.target ?? '',
                    baseline: existing?.baseline ?? unit,
                    articleSource,
                  },
                }
              })
            }}
          >
            <MenuItem value="unknown">{m.unknownOrigin}</MenuItem>
            <MenuItem value={EDITORIAL_SOURCE_LOCALE}>
              {messages.galleryLanguages[EDITORIAL_SOURCE_LOCALE]}
            </MenuItem>
            {locale === 'sv' && <MenuItem value="en">{messages.galleryLanguages.en}</MenuItem>}
          </TextField>
        )}
      </Stack>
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
      if (useSaved || (draft?.text === (latest.target ?? '') && !draft.articleSource)) {
        delete next[conflict]
      } else if (draft) {
        next[conflict] = { ...draft, baseline: latest }
      }

      return next
    })
    setConflict(undefined)
    setError('')
  }

  function anticipatedOutdated(unit: TranslationUnit | undefined) {
    return (
      !owner &&
      Boolean(unit?.target) &&
      unit?.freshness === 'current' &&
      sourcePresent &&
      normalizedSource?.changed === true
    )
  }

  const popupLocale = menu?.locale
  const targetFlags = adminTargetLocales.map((locale) => {
    const unit = target(locale)

    return (
      <TranslationFlag
        key={locale}
        locale={locale}
        item={unit}
        anticipated={anticipatedOutdated(unit)}
        missing={Boolean(unit && targetMissing(unit))}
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
  })

  const sourceEditor = (
    <EditingTextField
      {...editor}
      fullWidth
      lineHeightFlag={separateRows && editor.multiline}
      languageFlag={long ? undefined : sourceFlag}
      {...textRows}
      slotProps={{
        ...editor.slotProps,
        htmlInput: mergeSlotProps(editor.slotProps?.htmlInput, {
          'aria-required': requiredLabel || undefined,
        }),
      }}
    />
  )

  const feedbackMessage = error || loaded.error || (separateRows && conflict && m.conflict)
  const feedback = (
    <>
      {feedbackMessage && <Alert severity="error">{feedbackMessage}</Alert>}
      {conflict && (
        <Stack
          direction="row"
          className={styles.footer}
          useFlexGap
          sx={separateRows ? { flexWrap: 'wrap' } : undefined}
        >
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
    </>
  )
  const popover = (
    <TranslationPopover
      popup={menu}
      id={popupId}
      unit={selection}
      pending={pending}
      status={
        selection
          ? flagState(selection, anticipatedOutdated(selection), targetMissing(selection))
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
  )

  if (separateRows) {
    return (
      <>
        {adminLocales.map((locale, index) => (
          <EditorFieldRow key={locale}>
            <Box data-editor-control>
              {locale === EDITORIAL_SOURCE_LOCALE && (
                <FormLabel component="span" data-editor-label required={requiredLabel}>
                  {label}
                </FormLabel>
              )}
              <Stack data-editor-input className={styles.fields}>
                {locale === EDITORIAL_SOURCE_LOCALE
                  ? sourceEditor
                  : input(locale, targetFlags[index - 1])}
                {locale === (conflict ?? EDITORIAL_SOURCE_LOCALE) && feedback}
              </Stack>
            </Box>
          </EditorFieldRow>
        ))}
        {popover}
      </>
    )
  }

  return (
    <Stack className={styles.translation}>
      {long ? (
        <>
          <Stack direction="row" className={styles.heading}>
            {showLabel && (
              <FormLabel component="span" required={requiredLabel}>
                {label}
              </FormLabel>
            )}
            <Stack direction="row" className={styles.actions}>
              <Tooltip title={visible ? m.hideSource : m.showSource}>
                <IconButton
                  aria-label={visible ? m.hideSource : m.showSource}
                  onClick={toggleSource}
                  size="small"
                  className={styles.translate}
                  data-source={language === EDITORIAL_SOURCE_LOCALE || undefined}
                >
                  {visible ? <IconEyeOff size={17} /> : <IconEye size={17} />}
                </IconButton>
              </Tooltip>
              <TranslationFlag
                locale={EDITORIAL_SOURCE_LOCALE}
                selected={language === EDITORIAL_SOURCE_LOCALE}
                onSelect={() => {
                  setLanguage(EDITORIAL_SOURCE_LOCALE)
                  closeMenu(false)
                }}
              />
              {targetFlags}
            </Stack>
          </Stack>
          {language === EDITORIAL_SOURCE_LOCALE ? (
            sourceEditor
          ) : (
            <TranslationComparison
              visible={visible}
              source={
                <Stack className={styles.textColumn}>
                  <Typography variant="body2" color="textSecondary">
                    {m.source}
                  </Typography>
                  <TranslationSourceText value={sourceValue} long />
                </Stack>
              }
              target={
                <Stack className={styles.textColumn}>
                  <Typography
                    variant="body2"
                    color="textSecondary"
                    data-required-label={sourcePresent || undefined}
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
            <FormLabel component="span" data-editor-label required={requiredLabel}>
              {label}
            </FormLabel>
            <Stack data-editor-input className={styles.fields}>
              {sourceEditor}
              {adminTargetLocales.map((locale, index) => input(locale, targetFlags[index]))}
            </Stack>
          </Box>
        </EditorFieldRow>
      )}
      {feedback}
      {popover}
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
