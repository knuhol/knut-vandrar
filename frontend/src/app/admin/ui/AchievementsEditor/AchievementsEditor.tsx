'use client'

import { useContext, useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { IconAward, IconTrophy } from '@tabler/icons-react'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
} from '../ManagedTranslationField/ManagedTranslationField'
import {
  Panel,
  MasterDetail,
  RecordEntry,
  RecordList,
  RecordText,
} from '../EditorPanels/EditorPanels'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { EditorFieldRow, EditorFieldStack } from '../EditorFieldRow/EditorFieldRow'
import { IconIdentifier, IconPicker } from '../IconPicker/IconPicker'
import { ReadError } from '../ReadError'
import { useAdminSectionRead, useEditorSections } from '../EditorSections/EditorSections'
import { useCollectionTranslationReadiness } from '../useTranslationPoll'
import { EditorSection } from '../EditorSection/EditorSection'
import { invalidFields, useExplicitFieldErrors } from '../SectionSave'
import {
  DraftOwner,
  PersistenceControls,
  draftPath,
} from '../PersistenceControls/PersistenceControls'
import { AdminMessage } from '../AdminMessage/AdminMessage'
import { useAdminFeedback } from '../useAdminFeedback'
import styles from './AchievementsEditor.module.scss'
import { EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'
import { api } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { achievementSection, achievementTextFields } from '@/admin/resources'
import type { Hike } from '@/api/hikes'

type Achievement = Hike['achievements'][number]
type Content = { title: string; description: string }
type Localized = { [EDITORIAL_SOURCE_LOCALE]?: Achievement }
const emptyText = (): Content => ({ title: '', description: '' })

function content(item?: Achievement): Content {
  return item ? { title: item.title, description: item.description || '' } : emptyText()
}

function AchievementEditor({
  hikeId,
  field,
  setField,
  rowKey,
  initial,
  allowReorder,

  onSaved,
  onDeleted,
  onDirtyChange,
  onWriteChange,
}: {
  hikeId: string
  field: keyof Content
  setField: (field: keyof Content) => void
  rowKey: string
  initial?: Localized
  allowReorder: boolean
  onSaved: (key: string, value: Localized) => void
  onDeleted: (key: string) => void
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (key: string, dirty: boolean) => void
}) {
  const owner = useContext(DraftOwner)
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const [saved, setSaved] = useState<Localized>(initial || {})
  const [draft, setDraft] = useState(() => content(initial?.[EDITORIAL_SOURCE_LOCALE]))
  const [targetsDirty, setTargetsDirty] = useState<Record<string, number>>({})
  const targetSaves = useRef(new Map<string, CaptureTargetEdits>())
  const reportTargets = useCallback((key: string, dirty: boolean) => {
    setTargetsDirty((current) =>
      !dirty && !current[key]
        ? current
        : { ...current, [key]: dirty ? (current[key] ?? 0) + 1 : 0 },
    )
  }, [])
  const register = useCallback((fieldType: string, save: CaptureTargetEdits | null) => {
    if (save) {
      targetSaves.current.set(fieldType, save)
    } else {
      targetSaves.current.delete(fieldType)
    }
  }, [])
  const achievementId = saved[EDITORIAL_SOURCE_LOCALE]?.id ?? ''
  const translationScope = useMemo(
    () => ({ id: achievementId, onDirty: reportTargets, onWrite: onWriteChange, register }),
    [achievementId, reportTargets, onWriteChange, register],
  )
  const [icon, setIcon] = useState(initial?.[EDITORIAL_SOURCE_LOCALE]?.icon || 'backpack')
  const [order, setOrder] = useState(String(initial?.[EDITORIAL_SOURCE_LOCALE]?.sort_order ?? 0))
  const [mutation, setMutation] = useState<'' | 'save' | 'delete'>('')
  const busy = Boolean(mutation)
  const { feedback, show } = useAdminFeedback()
  const sourceChanged =
    JSON.stringify(draft) !== JSON.stringify(content(saved[EDITORIAL_SOURCE_LOCALE]))
  const awaitingInput = !draft.title.trim()
  const sourceDirty =
    sourceChanged ||
    icon !== (saved[EDITORIAL_SOURCE_LOCALE]?.icon ?? 'backpack') ||
    order !== String(saved[EDITORIAL_SOURCE_LOCALE]?.sort_order ?? 0)
  const dirty = sourceDirty || Object.values(targetsDirty).some(Boolean)

  useEffect(() => {
    onDirtyChange(rowKey, dirty)
    return () => {
      onDirtyChange(rowKey, false)
    }
  }, [rowKey, dirty, onDirtyChange])

  async function save(explicit: boolean) {
    const issues = invalidFields(form.current)
    if (!draft.title.trim() && !issues.some(({ path }) => path.join('.') === 'en.title')) {
      issues.push({
        path: [EDITORIAL_SOURCE_LOCALE, 'title'],
        message: messages.persistence.waitTitle,
      })
    }
    const invalidText = issues.find(({ path }) => path[0] === EDITORIAL_SOURCE_LOCALE)?.path[1]
    if (explicit && (invalidText === 'title' || invalidText === 'description')) {
      setField(invalidText)
    }
    validation.assign(issues, explicit)
    if (issues.length > 0 || !dirty) {
      return
    }
    onWriteChange?.(true)
    setMutation('save')
    show('')
    try {
      const targets = captureSectionTranslations(targetSaves.current.values())
      const targetChanges = await targets.prepare()
      const next = { ...saved }
      let entity = saved[EDITORIAL_SOURCE_LOCALE]
      if (!entity || sourceDirty || targetChanges.length > 0) {
        const payload = {
          hike_id: hikeId,
          icon,
          sort_order: Number(order),
          source: { title: draft.title, description: draft.description || null },
        }
        entity = (entity
          ? await saveFields(
              draftPath(`achievements/${entity.id}`, owner),
              {
                hike_id: hikeId,
                icon: entity.icon,
                sort_order: entity.sort_order,
                source: { title: entity.title, description: entity.description ?? null },
              },
              payload,
              explicit,
              entity,
              targetChanges,
            )
          : await api(
              draftPath('achievements?request_id=' + encodeURIComponent(rowKey), owner),
              'POST',
              {
                ...payload,
                ...(targetChanges.length > 0 ? { translation_changes: targetChanges } : {}),
              },
            )) as unknown as Achievement
        targets.accept(entity)
        const canonical = entity
        setDraft((current) => acknowledgedFields(draft, current, content(canonical)))
        setIcon((current) => (current === icon ? canonical.icon : current))
        setOrder((current) => (current === order ? String(canonical.sort_order) : current))
        next[EDITORIAL_SOURCE_LOCALE] = entity
        setSaved({ ...next })
      }
      onSaved(rowKey, next)
    } catch (error) {
      if (
        !validation.report(error, explicit, (path) => {
          const key = path.at(-1) ?? ''
          if (key === 'title' || key === 'description') {
            if (explicit) {
              setField(key)
            }
            return [EDITORIAL_SOURCE_LOCALE, key]
          }

          return path
        })
      ) {
        show(error instanceof Error ? error.message : messages.saveFailed)
      }
    } finally {
      onWriteChange?.(false)
      setMutation('')
    }
  }

  async function remove() {
    if (
      saved[EDITORIAL_SOURCE_LOCALE] &&
      !(await confirmAdmin(
        'delete',
        messages.achievementDeleteConfirmation.replace(
          '{name}',
          saved[EDITORIAL_SOURCE_LOCALE].title,
        ),
        messages.deletionSubjects.achievement,
      ))
    ) {
      return
    }
    onWriteChange?.(true)
    setMutation('delete')
    show('')
    try {
      if (saved[EDITORIAL_SOURCE_LOCALE]) {
        await api(`achievements/${saved[EDITORIAL_SOURCE_LOCALE].id}`, 'DELETE')
      }
      onDeleted(rowKey)
    } catch (error) {
      show(error instanceof Error ? error.message : messages.deleteFailed)
    } finally {
      onWriteChange?.(false)
      setMutation('')
    }
  }

  return (
    <Box>
      <Stack
        component="form"
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save(true)
        }}
      >
        <EditorFieldStack>
          <IconPicker
            value={icon}
            onChange={(value) => {
              validation.clear('icon')
              setIcon(value)
            }}
            label={messages.achievementIcon}
            error={validation.field('icon').helperText}
          />
          <EditorFieldRow>
            <TextField
              label={messages.achievementOrder}
              type="number"
              value={order}
              required
              {...validation.field('sort_order')}
              disabled={!allowReorder}
              slotProps={{ htmlInput: { min: 0, step: 1 } }}
              onChange={(event) => {
                validation.clear('sort_order')
                setOrder(event.target.value)
              }}
            />
          </EditorFieldRow>
          <ManagedTranslationScope.Provider value={translationScope}>
            {(['title', 'description'] as const).map((textKey) => {
              const label = messages[achievementTextFields[textKey].label]
              return (
                <Box key={textKey} hidden={textKey !== field}>
                  <ManagedTranslationField
                    field={'achievement.' + textKey}
                    long={false}
                    requiredLabel={textKey === 'title'}
                    id={achievementId}
                    label={label}
                    maxLength={achievementTextFields[textKey].maxLength}
                    editor={{
                      value: draft[textKey],
                      required: textKey === 'title',
                      'data-field': 'en.' + textKey,
                      error: Boolean(validation.issues['en.' + textKey]),
                      helperText: validation.issues['en.' + textKey],
                      slotProps: {
                        htmlInput: {
                          'aria-label': `${label} · ${messages.galleryLanguages[EDITORIAL_SOURCE_LOCALE]}`,
                          lang: EDITORIAL_SOURCE_LOCALE,
                          maxLength: achievementTextFields[textKey].maxLength,
                        },
                      },
                      onChange: (event) => {
                        validation.clear('en.' + textKey)
                        setDraft((current) => ({ ...current, [textKey]: event.target.value }))
                      },
                    }}
                  />
                </Box>
              )
            })}
          </ManagedTranslationScope.Provider>
        </EditorFieldStack>

        <PersistenceControls
          action={messages.persistence.saveAchievement}
          persisted={Boolean(saved[EDITORIAL_SOURCE_LOCALE])}
          waiting={awaitingInput ? messages.persistence.waitTitle : undefined}
          signature={dirty ? JSON.stringify([icon, order, draft, targetsDirty]) : ''}
          pending={busy}
          operation={mutation === 'delete' ? messages.persistence.deleting : undefined}
          failure={feedback.message}
          invalid={Object.keys(validation.issues).length > 0}
          onSave={save}
          submit
        />
        <EditorActionRow>
          <Button
            color="error"
            variant="outlined"
            disabled={busy}
            onClick={() => {
              void remove()
            }}
          >
            {saved[EDITORIAL_SOURCE_LOCALE]
              ? messages.hikeEditor.deleteAchievement
              : messages.cancel}
          </Button>
        </EditorActionRow>
      </Stack>
    </Box>
  )
}

export function AchievementsEditor({
  hikeId,
  sourceMissing,
  onDirtyChange,
  onWriteChange,
}: {
  hikeId: string
  sourceMissing?: boolean
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [field, setField] = useState<keyof Content>('title')
  const { isExpanded } = useEditorSections()
  const translationReadiness = useCollectionTranslationReadiness(
    hikeId,
    'achievements',
    isExpanded(achievementSection.title),
  )
  const [countKnown, setCountKnown] = useState(false)
  const {
    error: initialError,
    setError: setInitialError,
    retry: retryRead,
    revision: readRevision,
  } = useAdminSectionRead(achievementSection.title, countKnown)
  const [items, setItems] = useState<Record<string, Localized>>({})
  const [total, setTotal] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const creating = Object.values(items).some((item) => !item[EDITORIAL_SOURCE_LOCALE])
  const [busy, setBusy] = useState(true)
  const [picked, setPicked] = useState<string>()
  const [dirtyRows, setDirtyRows] = useState<Record<string, boolean>>({})
  const { feedback, show } = useAdminFeedback()
  const dirty = Object.values(dirtyRows).some(Boolean)
  const trackDirty = useCallback((key: string, changed: boolean) => {
    setDirtyRows((current) => (current[key] === changed ? current : { ...current, [key]: changed }))
  }, [])
  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  const load = useCallback(
    async (offset: number, signal?: AbortSignal) => {
      const page = (await api(
        `achievements?hike_id=${hikeId}&locale=${EDITORIAL_SOURCE_LOCALE}&limit=24&offset=${String(offset)}`,
        'GET',
        undefined,
        signal,
      )) as unknown as { items: Achievement[]; total: number }
      const next = Object.fromEntries(
        page.items.map((item) => [item.id, { [EDITORIAL_SOURCE_LOCALE]: item }]),
      )

      return { next, total: page.total, count: page.items.length }
    },
    [hikeId],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(0, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setItems(result.next)
          setTotal(result.total)
          setCountKnown(true)
          setLoaded(result.count)
        }
        return undefined
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setInitialError(error instanceof Error ? error.message : messages.loadFailed)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setBusy(false)
        }
      })

    return () => {
      controller.abort()
    }
  }, [load, readRevision, setInitialError])

  function saved(key: string, value: Localized) {
    const id = value[EDITORIAL_SOURCE_LOCALE]?.id
    if (!id) {
      return
    }
    setItems((current) => ({ ...current, [key]: value }))
    translationReadiness.invalidate()
    if (!items[key][EDITORIAL_SOURCE_LOCALE]) {
      setTotal((current) => current + 1)
      setLoaded((current) => current + 1)
    }
  }
  function deleted(key: string) {
    setItems((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== key)))
    translationReadiness.invalidate()
    if (items[key][EDITORIAL_SOURCE_LOCALE]) {
      setTotal((current) => current - 1)
      setLoaded((current) => current - 1)
    }
  }

  const entries = Object.entries(items).sort(
    ([, a], [, b]) =>
      (a[EDITORIAL_SOURCE_LOCALE]?.sort_order ?? 0) - (b[EDITORIAL_SOURCE_LOCALE]?.sort_order ?? 0),
  )
  const active = picked && Object.hasOwn(items, picked) ? picked : entries[0]?.[0]

  let achievementProgress
  if (sourceMissing) {
    achievementProgress = 'missing' as const
  } else if (countKnown && (total === 0 || translationReadiness.data !== undefined)) {
    achievementProgress = hikeCountState('achievements', total).progress
  } else {
    achievementProgress = 'unknown' as const
  }

  return (
    <EditorSection
      sectionId={achievementSection.title}
      title={messages[achievementSection.title]}
      summary={countKnown ? hikeCountState('achievements', total).summary : undefined}
      progress={achievementProgress}
      translationsMissing={total > 0 && translationReadiness.data === true}
      nestedDirty={dirty}
    >
      {initialError && <ReadError message={initialError} retry={retryRead} />}
      {translationReadiness.error && (
        <ReadError message={translationReadiness.error} retry={translationReadiness.refresh} />
      )}
      <Stack spacing={2}>
        <MasterDetail>
          <Panel title={messages.hikeEditor.milestones} icon={IconAward}>
            <Button
              variant="outlined"
              disabled={busy || creating || loaded < total}
              onClick={() => {
                const key = crypto.randomUUID()
                setItems((current) => ({ ...current, [key]: {} }))
                setPicked(key)
              }}
            >
              {messages.addAchievement}
            </Button>
            <RecordList>
              {entries.map(([key, item]) => (
                <RecordEntry
                  dirty={Boolean(dirtyRows[key])}
                  key={key}
                  selected={key === active}
                  onClick={() => {
                    setPicked(key)
                  }}
                >
                  <Box className={styles.hikeIcon}>
                    <AdminSupportedIcon
                      icon={item[EDITORIAL_SOURCE_LOCALE]?.icon ?? 'backpack'}
                      size={18}
                    />
                  </Box>
                  <RecordText
                    primary={item[EDITORIAL_SOURCE_LOCALE]?.title || messages.newAchievement}
                    secondary={
                      item[EDITORIAL_SOURCE_LOCALE]?.icon && (
                        <IconIdentifier>{item[EDITORIAL_SOURCE_LOCALE].icon}</IconIdentifier>
                      )
                    }
                  />
                </RecordEntry>
              ))}
            </RecordList>
            {busy && <Typography role="status">{messages.loading}</Typography>}
            {creating || loaded < total ? (
              <Typography>
                {creating ? messages.persistence.finishNew : messages.persistence.loadAll}
              </Typography>
            ) : null}
          </Panel>
          <Panel
            dirty={Boolean(active && dirtyRows[active])}
            rows
            formWidth="wide"
            title={messages.hikeEditor.achievementDetails}
            icon={IconTrophy}
          >
            <TextField
              select
              label={messages.achievementTextField}
              value={field}
              onChange={(event) => {
                setField(event.target.value === 'title' ? 'title' : 'description')
              }}
            >
              {(['title', 'description'] as const).map((key) => (
                <MenuItem key={key} value={key}>
                  {messages[achievementTextFields[key].label]}
                </MenuItem>
              ))}
            </TextField>
            {entries.map(([key, initial]) => (
              <div key={key} hidden={key !== active}>
                <AchievementEditor
                  hikeId={hikeId}
                  field={field}
                  setField={setField}
                  rowKey={key}
                  initial={initial}
                  allowReorder={loaded === total}
                  onSaved={saved}
                  onDeleted={deleted}
                  onDirtyChange={trackDirty}
                  onWriteChange={onWriteChange}
                />
              </div>
            ))}
          </Panel>
        </MasterDetail>{' '}
        {loaded < total && (
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true)
              show('')
              void load(loaded)
                .then((result) => {
                  setItems((current) => ({ ...current, ...result.next }))
                  setLoaded((current) => current + result.count)
                  setTotal(result.total)

                  return undefined
                })
                .catch((error: unknown) => {
                  show(error instanceof Error ? error.message : messages.loadFailed)
                })
                .finally(() => {
                  setBusy(false)
                })
            }}
          >
            {messages.loadMoreAchievements}
          </Button>
        )}
        {feedback.message && (
          <AdminMessage message={feedback.message} severity={feedback.severity} />
        )}
      </Stack>
    </EditorSection>
  )
}
