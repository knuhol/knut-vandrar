'use client'

import { useContext, useCallback, useEffect, useState, useRef } from 'react'
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'

import { Award, Backpack, Compass, Footprints, Globe, Mountain, Tent, Trophy } from 'lucide-react'
import { EditingTextField } from './HikeWorkspace/EditingTextField'
import { HikeAutomationIndicator } from './HikeAutomationIndicator'
import { LocalizedField, inlineTranslationLocales } from './HikeWorkspace/LocalizedField'
import { Panel, MasterDetail, RecordEntry, listingScrollSx } from './EditorPanels'
import { EditorFieldRow } from './EditorFieldRow'
import { EditorSection } from './EditorSection'
import { useExplicitFieldErrors } from './SectionSave'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'
import { AdminMessage } from './AdminMessage'
import { useAdminFeedback } from './useAdminFeedback'
import { adminColor } from '@/admin/palette'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'
import { api } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { achievementSection, achievementTextFields, schemaFor, text } from '@/admin/resources'
import type { Locale } from '@/i18n/routing'
import type { Hike } from '@/api/hikes'

type Achievement = Hike['achievements'][number]
type Content = { title: string; description: string }
type Localized = Partial<Record<Locale, Achievement>>
const achievementIcons = {
  backpack: Backpack,
  trophy: Trophy,
  distance: Footprints,
  arctic: Globe,
  mountain: Mountain,
  compass: Compass,
  tent: Tent,
}
const icons = schemaFor('AchievementIcon').enum || []
const emptyText = (): Content => ({ title: '', description: '' })

function content(item: Achievement | undefined, locale: Locale): Content {
  return item?.translation.locale === locale
    ? { title: item.title, description: item.description || '' }
    : emptyText()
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
  const [drafts, setDrafts] = useState(
    () =>
      Object.fromEntries(
        inlineTranslationLocales.map((locale) => [locale, content(initial?.[locale], locale)]),
      ) as Record<Locale, Content>,
  )
  const [icon, setIcon] = useState(initial?.en?.icon || 'backpack')
  const [order, setOrder] = useState(String(initial?.en?.sort_order ?? 0))
  const [mutation, setMutation] = useState<'' | 'save' | 'delete'>('')
  const busy = Boolean(mutation)
  const { feedback, show } = useAdminFeedback()
  const changedLocales = inlineTranslationLocales.filter(
    (locale) => JSON.stringify(drafts[locale]) !== JSON.stringify(content(saved[locale], locale)),
  )
  const awaitingInput = !saved.en && !drafts.en.title.trim()
  const dirty =
    changedLocales.length > 0 ||
    icon !== (saved.en?.icon ?? 'backpack') ||
    order !== String(saved.en?.sort_order ?? 0)

  useEffect(() => {
    onDirtyChange(rowKey, dirty)
    return () => {
      onDirtyChange(rowKey, false)
    }
  }, [rowKey, dirty, onDirtyChange])

  async function save(explicit: boolean) {
    if (!validation.validate(form.current, explicit) || !dirty) {
      return
    }
    onWriteChange?.(true)
    setMutation('save')
    show('')
    let language: Locale = 'en'
    try {
      if (
        !drafts.en.title.trim() ||
        changedLocales.some((locale) => !drafts[locale].title.trim())
      ) {
        if (explicit) {
          setField('title')
        }
        validation.assign(
          inlineTranslationLocales
            .filter(
              (locale) =>
                (locale === 'en' || changedLocales.includes(locale)) &&
                !drafts[locale].title.trim(),
            )
            .map((locale) => ({
              path: [locale, 'title'],
              message: messages.achievementTitleRequired,
            })),
          explicit,
        )
        return
      }
      if (!order.trim() || !Number.isInteger(Number(order)) || Number(order) < 0) {
        throw new Error(messages.achievementOrderInvalid)
      }
      const next = { ...saved }
      let entity = saved.en
      if (
        !entity ||
        changedLocales.includes('en') ||
        icon !== entity.icon ||
        order !== String(entity.sort_order)
      ) {
        const payload = {
          hike_id: hikeId,
          icon,
          sort_order: Number(order),
          english: { title: drafts.en.title, description: drafts.en.description || null },
        }
        entity = (entity
          ? await saveFields(
              draftPath(`achievements/${entity.id}`, owner),
              {
                hike_id: hikeId,
                icon: entity.icon,
                sort_order: entity.sort_order,
                english: { title: entity.title, description: entity.description ?? null },
              },
              payload,
              explicit,
              entity,
            )
          : await api(
              draftPath('achievements?request_id=' + encodeURIComponent(rowKey), owner),
              'POST',
              payload,
            )) as unknown as Achievement
        const canonical = entity
        setDrafts((current) => ({
          ...current,
          en: acknowledgedFields(drafts.en, current.en, content(canonical, 'en')),
        }))
        setIcon((current) => (current === icon ? canonical.icon : current))
        setOrder((current) => (current === order ? String(canonical.sort_order) : current))
        next.en = entity
        setSaved({ ...next })
      }
      for (const locale of changedLocales.filter((locale) => locale !== 'en')) {
        language = locale
        const previous = saved[locale]
        const before =
          previous?.translation.locale === locale
            ? { title: previous.title, description: previous.description ?? null }
            : { title: null, description: null }
        const savedTranslation = (await saveFields(
          draftPath(`achievements/${entity.id}/translations/${locale}`, owner),
          before,
          {
            title: drafts[locale].title,
            description: drafts[locale].description || null,
          },
          explicit,
        )) as unknown as Achievement
        next[locale] = savedTranslation
        setSaved({ ...next })
        setDrafts((current) => ({
          ...current,
          [locale]: acknowledgedFields(
            drafts[locale],
            current[locale],
            content(savedTranslation, locale),
          ),
        }))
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
            return [language, key]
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
      saved.en &&
      !(await confirmAdmin(
        'delete',
        messages.achievementDeleteConfirmation.replace('{name}', saved.en.title),
        messages.deletionSubjects.achievement,
      ))
    ) {
      return
    }
    onWriteChange?.(true)
    setMutation('delete')
    show('')
    try {
      if (saved.en) {
        await api(`achievements/${saved.en.id}`, 'DELETE')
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
        onBlurCapture={
          awaitingInput
            ? (event) => {
                validation.validateInput(event.target)
              }
            : undefined
        }
        noValidate
        spacing={2}
        onSubmit={(event) => {
          event.preventDefault()
          void save(true)
        }}
      >
        {saved.en && (
          <Button variant="outlined" href={adminHref('hikes', hikeId, 'achievements', saved.en.id)}>
            {messages.directories.childDetails}
          </Button>
        )}
        <Stack gap={1}>
          <EditorFieldRow>
            <TextField
              select
              label={messages.achievementIcon}
              slotProps={{ inputLabel: { required: true } }}
              value={icon}
              onChange={(event) => {
                setIcon(event.target.value as Achievement['icon'])
              }}
            >
              {icons.map((value) => (
                <MenuItem key={text(value)} value={text(value)}>
                  {text(value).replaceAll('_', ' ')}
                </MenuItem>
              ))}
            </TextField>
          </EditorFieldRow>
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
                setOrder(event.target.value)
              }}
            />
          </EditorFieldRow>
        </Stack>

        <LocalizedField
          key={field}
          label={messages[achievementTextFields[field].label]}
          renderLabelAdornment={(locale) =>
            locale !== 'en' && (
              <HikeAutomationIndicator
                section="achievements"
                field={locale + '.' + field}
                fieldLabel={messages.galleryLanguages[locale]}
              />
            )
          }
          render={(locale) => {
            const modified = changedLocales.includes(locale)
            const metadata = saved[locale]?.translation
            const status =
              modified && locale !== 'en'
                ? messages.galleryManualOnSave
                : metadata?.locale === locale
                  ? messages.translationReviewLabels[metadata.review_status] ||
                    messages.translationStatusUnknown
                  : messages.galleryTranslationMissing
            return (
              <EditingTextField
                key={locale}
                label={messages.galleryLanguages[locale]}
                value={drafts[locale][field]}
                multiline
                required={field === 'title' && (locale === 'en' || modified)}
                data-field={locale + '.' + field}
                error={Boolean(validation.issues[locale + '.' + field])}
                helperText={
                  validation.issues[locale + '.' + field] ??
                  (validation.issues[locale + '.title']
                    ? messages.achievementTitleRequired
                    : locale === 'en'
                      ? undefined
                      : status)
                }
                slotProps={{
                  htmlInput: {
                    'aria-label':
                      messages.galleryLanguages[locale] +
                      ' · ' +
                      messages[achievementTextFields[field].label],
                    lang: locale,
                    maxLength: achievementTextFields[field].maxLength,
                  },
                }}
                onChange={(event) => {
                  const entered = event.target.value
                  setDrafts((current) => ({
                    ...current,
                    [locale]: { ...current[locale], [field]: entered },
                  }))
                }}
              />
            )
          }}
        />

        <PersistenceControls
          action={messages.persistence.saveAchievement}
          persisted={Boolean(saved.en)}
          waiting={awaitingInput ? messages.persistence.waitTitle : undefined}
          signature={dirty ? JSON.stringify([icon, order, drafts]) : ''}
          pending={busy}
          operation={mutation === 'delete' ? messages.persistence.deleting : undefined}
          failure={feedback.message}
          invalid={Object.keys(validation.issues).length > 0}
          onSave={save}
          submit
        />
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          <Button
            color="error"
            variant="outlined"
            disabled={busy}
            onClick={() => {
              void remove()
            }}
          >
            {saved.en ? messages.hikeEditor.deleteAchievement : messages.cancel}
          </Button>
        </Stack>
      </Stack>
    </Box>
  )
}

export function AchievementsEditor({
  hikeId,
  onDirtyChange,
  onWriteChange,
}: {
  hikeId: string
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [field, setField] = useState<keyof Content>('title')
  const [countKnown, setCountKnown] = useState(false)
  const [items, setItems] = useState<Record<string, Localized>>({})
  const [total, setTotal] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const creating = Object.values(items).some((item) => !item.en)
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
      const pages = await Promise.all(
        inlineTranslationLocales.map(async (locale) => ({
          locale,
          page: (await api(
            `achievements?hike_id=${hikeId}&locale=${locale}&limit=24&offset=${String(offset)}`,
            'GET',
            undefined,
            signal,
          )) as unknown as { items: Achievement[]; total: number },
        })),
      )
      const next: Record<string, Localized> = {}
      for (const { locale, page } of pages) {
        for (const item of page.items) {
          ;(next[item.id] ??= {})[locale] = item
        }
      }
      return { next, total: pages[0].page.total, count: pages[0].page.items.length }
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
          show(error instanceof Error ? error.message : messages.loadFailed)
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
  }, [load, show])

  function saved(key: string, value: Localized) {
    const id = value.en?.id
    if (!id) {
      return
    }
    setItems((current) => ({ ...current, [key]: value }))
    if (!items[key].en) {
      setTotal((current) => current + 1)
      setLoaded((current) => current + 1)
    }
  }
  function deleted(key: string) {
    setItems((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== key)))
    if (items[key].en) {
      setTotal((current) => current - 1)
      setLoaded((current) => current - 1)
    }
  }

  const entries = Object.entries(items).sort(
    ([, a], [, b]) => (a.en?.sort_order ?? 0) - (b.en?.sort_order ?? 0),
  )
  const active = picked && Object.hasOwn(items, picked) ? picked : entries[0]?.[0]
  return (
    <EditorSection
      sectionId={achievementSection.title}
      title={messages[achievementSection.title]}
      {...(countKnown ? hikeCountState('achievements', total) : { progress: 'unknown' })}
      nestedDirty={dirty}
    >
      <Stack spacing={2}>
        <MasterDetail>
          <Panel title={messages.hikeEditor.milestones} icon={Award}>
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
            <Stack sx={listingScrollSx}>
              {entries.map(([key, item]) => (
                <RecordEntry
                  dirty={Boolean(dirtyRows[key])}
                  key={key}
                  selected={key === active}
                  onClick={() => {
                    setPicked(key)
                  }}
                >
                  <Box
                    component={achievementIcons[item.en?.icon ?? 'backpack']}
                    size={18}
                    aria-hidden
                    sx={{ color: adminColor('entity', 'hike'), mr: 1.5, flexShrink: 0 }}
                  />
                  <Stack>
                    <Typography>{item.en?.title || messages.newAchievement}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {item.en?.icon}
                    </Typography>
                  </Stack>
                </RecordEntry>
              ))}
            </Stack>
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
            icon={Trophy}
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
