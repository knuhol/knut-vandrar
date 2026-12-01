'use client'

import { useContext, useEffect, useRef, useState } from 'react'
import {
  Box,
  ListItemButton,
  Button,
  Tooltip,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Camera, Images, Image as ImageIcon, ArrowUp, ArrowDown } from 'lucide-react'
import { EditingTextField } from './HikeWorkspace/EditingTextField'
import { Panel, Panels } from './HikeWorkspace/Panels'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { AdminMessage } from './AdminMessage'
import { useAdminFeedback } from './useAdminFeedback'
import { useExplicitFieldErrors } from './SectionSave'
import { EditorFieldRow } from './EditorFieldRow'
import { LocalizedField } from './HikeWorkspace/LocalizedField'
import { EditorSection } from './EditorSection'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { uploadLimits } from '@/admin/uploads'
import { api, ApiError } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import { adminColor, unsavedSurface } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { photoText, photoTextChanged, type GalleryText } from '@/admin/galleryText'
import { routing, type Locale } from '@/i18n/routing'
import { adminHref } from '@/admin/routes'
import { galleryTextFields, gallerySection } from '@/admin/resources'
import type { getPhotos } from '@/api/hikes'

type PhotoPage = Awaited<ReturnType<typeof getPhotos>>
type Photo = PhotoPage['items'][number]
const locales: Locale[] = ['en', ...routing.locales.filter((locale) => locale !== 'en')]
type LocalizedPage = { locale: Locale; page: PhotoPage }

async function fetchPages(hikeId: string, offset: number, limit: number): Promise<LocalizedPage[]> {
  return Promise.all(
    locales.map(async (locale) => ({
      locale,
      page: (await api(
        `hikes/${hikeId}/photos?locale=${locale}&limit=${String(limit)}&offset=${String(offset)}`,
      )) as unknown as PhotoPage,
    })),
  )
}

function mergePages(previous: Partial<Record<string, Photo>>, pages: LocalizedPage[]) {
  const next = { ...previous }
  for (const { locale, page } of pages) {
    for (const photo of page.items) {
      next[`${photo.id}:${locale}`] = photo
    }
  }
  return next
}

export function GalleryEditor({
  hikeId,
  onDirtyChange,
  onWriteChange,
  cover,
  coverDirty,
  coverSummary,
}: {
  hikeId: string
  cover?: React.ReactNode
  coverSummary?: string
  coverDirty?: boolean
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [countKnown, setCountKnown] = useState(false)
  const [items, setItems] = useState<Photo[]>([])
  const [total, setTotal] = useState(0)
  const [drafts, setDrafts] = useState<Partial<Record<string, GalleryText>>>({})
  // Keep the comparison value from the first keystroke through list refreshes.
  const [editBases, setEditBases] = useState<Partial<Record<string, Photo | null>>>({})
  const validation = useExplicitFieldErrors('gallery')
  const owner = useContext(DraftOwner)
  const locks = useRef(new Set<string>())
  const [pending, setPending] = useState<string[]>([])
  const busy = pending.length > 0
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [uploads, setUploads] = useState<{ id: string; file: File }[]>([])
  const [uploadIndex, setUploadIndex] = useState(0)
  const [uploadTotal, setUploadTotal] = useState(0)
  const oversized = uploads.some(({ file }) => file.size > uploadLimits.photo)
  const uploadSignature = uploads.map((item) => item.id).join(',')

  const { feedback, show: setMessage } = useAdminFeedback()
  const [picked, setPicked] = useState<string>()
  const [localized, setLocalized] = useState<Partial<Record<string, Photo>>>({})

  function baseline(photo: Photo, locale: Locale) {
    return photoText(locale === 'en' ? photo : localized[`${photo.id}:${locale}`], locale)
  }

  function changedLocales(photo: Photo) {
    return locales.filter((locale) => {
      const draft = drafts[`${photo.id}:${locale}`]
      const key = `${photo.id}:${locale}`
      return (
        draft !== undefined &&
        photoTextChanged(
          draft,
          key in editBases
            ? photoText(editBases[key] ?? undefined, locale)
            : baseline(photo, locale),
        )
      )
    })
  }

  const [order, setOrder] = useState<{ before: string[]; value: string[] } | null>(null)
  const byId = new Map(items.map((item) => [item.id, item]))
  const orderIds = new Set(order?.value)
  const ordered = order
    ? [
        ...order.value.flatMap((id) => byId.get(id) ?? []),
        ...items.filter((item) => !orderIds.has(item.id)),
      ]
    : items
  const [field, setField] = useState<keyof GalleryText>('alt')
  const selectedPhoto = picked && byId.has(picked) ? picked : ordered[0]?.id
  const selectedRecord = selectedPhoto ? byId.get(selectedPhoto) : undefined
  const selectedIndex = ordered.findIndex((photo) => photo.id === selectedPhoto)
  const dirty =
    Boolean(order) || uploads.length > 0 || items.some((photo) => changedLocales(photo).length > 0)

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const pages = await fetchPages(hikeId, 0, 24)
        const page = pages[0].page
        if (active) {
          setLocalized(mergePages({}, pages))
          setItems(page.items)
          setTotal(page.total)
          setCountKnown(true)
        }
      } catch (error) {
        if (active) {
          setMessage(error instanceof Error ? error.message : messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [hikeId, setMessage])

  async function run(target: string, action: () => Promise<void>) {
    if (locks.current.has(target)) {
      return
    }
    locks.current.add(target)
    setPending([...locks.current])
    setFailures((previous) => ({ ...previous, [target]: '' }))
    const writing = target !== 'more'
    if (writing) {
      onWriteChange?.(true)
    }

    setMessage('')
    try {
      await action()
    } catch (error) {
      setFailures((previous) => ({
        ...previous,
        [target]: error instanceof Error ? error.message : messages.saveFailed,
      }))
    } finally {
      if (writing) {
        onWriteChange?.(false)
      }
      locks.current.delete(target)
      setPending([...locks.current])
    }
  }

  async function refresh(deletedId?: string) {
    // Keep unsaved caption drafts while refreshing after batch uploads or deletion.
    const loaded: Photo[] = []
    let count: number
    do {
      const pages = await fetchPages(hikeId, loaded.length, 100)
      const page = pages[0].page
      setLocalized((current) => mergePages(current, pages))
      loaded.push(...page.items)
      count = page.total
      if (page.items.length === 0) {
        break
      }
    } while (loaded.length < Math.min(count, Math.max(items.length, 24)))
    setItems([
      ...loaded,
      ...items.filter(
        (photo) =>
          photo.id !== deletedId &&
          changedLocales(photo).length > 0 &&
          !loaded.some((candidate) => candidate.id === photo.id),
      ),
    ])
    setTotal(count)
  }

  function move(index: number, direction: number) {
    setFailures((current) => ({ ...current, collection: '' }))
    const value = ordered.map((item) => item.id)
    const moved = value[index]
    value[index] = value[index + direction]
    value[index + direction] = moved
    const before = order?.before ?? items.map((item) => item.id)
    setOrder(value.every((id, index_) => id === before[index_]) ? null : { before, value })
  }
  async function saveCollection() {
    if (oversized || (!order && uploads.length === 0)) {
      return
    }
    await run('collection', async () => {
      setUploadIndex(0)
      // The order endpoint requires every persisted photo ID. Apply it before appending files.
      if (order) {
        try {
          await api(draftPath(`hikes/${hikeId}/photos/order`, owner), 'PUT', {
            ids: order.value,
            expected: order.before,
          })
        } catch (error) {
          if (error instanceof ApiError && error.status === 412) {
            await refresh()
          }
          throw error
        }
        setItems(ordered)
        setOrder(null)
      }
      if (uploads.length > 0) {
        setUploadTotal(uploads.length)
        for (const [index, item] of uploads.entries()) {
          setUploadIndex(index + 1)
          const saved = (await api(
            draftPath(`hikes/${hikeId}/photos?request_id=${item.id}`, owner),
            'POST',
            item.file,
          )) as unknown as Photo
          setItems((current) =>
            current.some((photo) => photo.id === saved.id) ? current : [...current, saved],
          )
          setUploads((current) => current.filter((file) => file.id !== item.id))
          setTotal((current) => current + 1)
        }
        try {
          await refresh()
        } catch (error) {
          setMessage(error instanceof Error ? error.message : messages.loadFailed)
        }
      }
    })
  }
  async function remove(id: string) {
    if (
      await confirmAdmin(
        'delete',
        messages.galleryDeleteConfirmation.replace(
          '{name}',
          items.find((photo) => photo.id === id)?.alt || id,
        ),
        messages.deletionSubjects.photo,
      )
    ) {
      await run(id, async () => {
        await api('photos/' + id, 'DELETE')
        await refresh(id)
      })
    }
  }

  function feedbackAt(target: string) {
    return feedback.message && feedback.target === target ? (
      <AdminMessage message={feedback.message} severity={feedback.severity} />
    ) : null
  }

  return (
    <EditorSection
      sectionId={gallerySection.title}
      title={messages[gallerySection.title]}
      {...(countKnown ? hikeCountState('photos', total) : { progress: 'unknown' })}
      summary={[coverSummary, countKnown && hikeCountState('photos', total).summary]
        .filter(Boolean)
        .join(' · ')}
      nestedDirty={dirty || coverDirty}
    >
      <Stack gap={1.5}>
        <Panel title={messages.hikeEditor.cover} icon={ImageIcon}>
          <EditorFieldRow compact>{cover}</EditorFieldRow>
        </Panel>
        <Panels columns="minmax(16rem, 0.8fr) minmax(28rem, 1.2fr)">
          <Panel title={messages.hikeEditor.gallery} icon={Images}>
            <Button
              component="label"
              variant="outlined"
              sx={{ alignSelf: 'flex-start' }}
              disabled={busy}
            >
              {messages.galleryUpload}
              <input
                type="file"
                aria-label={messages.galleryUpload}
                style={{ position: 'absolute', width: 1, height: 1, clipPath: 'inset(50%)' }}
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                disabled={busy}
                onChange={(event) => {
                  const input = event.target
                  const files = [...(input.files || [])]
                  input.value = ''
                  setUploads((previous) => [
                    ...previous,
                    ...files.map((file) => ({ id: crypto.randomUUID(), file })),
                  ])
                  setFailures((previous) => ({ ...previous, collection: '' }))
                }}
              />
            </Button>
            <details>
              <summary>{messages.hikeEditor.uploadHelp}</summary>
              {messages.galleryHelp}
            </details>
            {uploads.map((item) => (
              <Stack key={item.id} direction="row" alignItems="center">
                {item.file.name}
                {item.file.size > uploadLimits.photo && (
                  <Typography color="error">{messages.galleryFileTooLarge}</Typography>
                )}
                <Button
                  disabled={busy}
                  onClick={() => {
                    setFailures((current) => ({ ...current, collection: '' }))
                    setUploads((current) => current.filter((file) => file.id !== item.id))
                  }}
                >
                  {messages.remove}
                </Button>
              </Stack>
            ))}

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill,minmax(min(7rem,100%),1fr))',
                alignContent: 'start',
                gap: 0.75,
                overflowY: 'auto',
                flex: 1,
                minHeight: '12rem',
                contain: 'size',
                '@container panelPair (max-width:48rem)': { contain: 'none', maxHeight: '60dvh' },
                py: 0.5,
              }}
            >
              {ordered.map((photo, index) => {
                const modified = changedLocales(photo).length > 0
                const active = photo.id === selectedPhoto
                return (
                  <ListItemButton
                    selected={active}
                    key={photo.id}
                    aria-pressed={active}
                    aria-description={modified ? messages.unsavedChanges : undefined}
                    onClick={() => {
                      setPicked(photo.id)
                    }}
                    sx={{
                      display: 'block',
                      textAlign: 'left',
                      minWidth: 0,
                      p: 0.5,
                      border: 1,
                      borderRadius: 1,
                      ...(modified && {
                        '&.Mui-selected, &.Mui-selected:hover': { bgcolor: unsavedSurface },
                      }),
                      borderColor: modified
                        ? adminColor('persistence', 'unsaved')
                        : active
                          ? 'primary.main'
                          : 'divider',
                    }}
                  >
                    <Box
                      component="img"
                      loading="lazy"
                      src={'/api/admin/backend' + photo.thumbnail_url.slice(4)}
                      alt=""
                      sx={{ width: '100%', height: 80, display: 'block', objectFit: 'cover' }}
                    />

                    <Typography variant="body2" component="span" noWrap sx={{ display: 'block' }}>
                      {index + 1}. {photo.alt}
                    </Typography>
                  </ListItemButton>
                )
              })}
            </Box>
          </Panel>
          <Panel
            title={messages.hikeEditor.photoDetail}
            icon={Camera}
            dirty={Boolean(selectedRecord && changedLocales(selectedRecord).length > 0)}
          >
            <EditorFieldRow compact>
              <TextField
                size="small"
                select
                label={messages.galleryTextField}
                value={field}
                onChange={(event) => {
                  const selected = event.target.value
                  if (selected === 'alt' || selected === 'caption') {
                    setField(selected)
                  }
                }}
              >
                {Object.entries(galleryTextFields).map(([value, config]) => (
                  <MenuItem key={value} value={value}>
                    {messages[config.label]}
                  </MenuItem>
                ))}
              </TextField>
            </EditorFieldRow>

            {ordered.map((photo, index) => {
              const changed = changedLocales(photo).length > 0
              // Keep outstanding saves mounted when selecting another thumbnail.
              if (photo.id !== selectedPhoto && !changed && !pending.includes(photo.id)) {
                return null
              }
              return (
                <Box key={photo.id} hidden={photo.id !== selectedPhoto}>
                  <Stack spacing={2}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="subtitle2">
                        {messages.directories.photo.replace('{number}', String(index + 1))}
                      </Typography>
                    </Stack>
                    <Button
                      variant="outlined"
                      href={adminHref('hikes', hikeId, 'photos', photo.id)}
                    >
                      {messages.directories.childDetails}
                    </Button>

                    <LocalizedField
                      key={field}
                      label={messages[galleryTextFields[field].label]}
                      render={(locale) => {
                        const key = `${photo.id}:${locale}`
                        const saved = baseline(photo, locale)
                        const draft = drafts[key] || saved
                        const modified = photoTextChanged(draft, saved)
                        const text = locale === 'en' ? photo : localized[key]
                        const status =
                          modified && locale !== 'en'
                            ? messages.galleryManualOnSave
                            : text?.translation.locale === locale
                              ? messages.translationReviewLabels[
                                  String(
                                    text.translation.review_status,
                                  ) as keyof typeof messages.translationReviewLabels
                                ] || messages.translationStatusUnknown
                              : messages.galleryTranslationMissing
                        return (
                          <EditingTextField
                            size="small"
                            key={locale}
                            label={messages.galleryLanguages[locale]}
                            value={draft[field]}
                            multiline
                            data-field={key + '.' + field}
                            error={Boolean(validation.issues[key + '.' + field])}
                            helperText={
                              validation.issues[key + '.' + field] ??
                              (locale === 'en' ? undefined : status)
                            }
                            slotProps={{
                              htmlInput: {
                                'aria-label':
                                  messages.galleryLanguages[locale] +
                                  ' · ' +
                                  messages[galleryTextFields[field].label],
                                lang: locale,
                                maxLength: galleryTextFields[field].maxLength,
                              },
                            }}
                            onChange={(event) => {
                              validation.clear(key + '.' + field)
                              setFailures((current) => ({ ...current, [photo.id]: '' }))
                              const next = { ...draft, [field]: event.target.value }
                              const original =
                                drafts[key] && key in editBases ? editBases[key] : (text ?? null)
                              const reverted = !photoTextChanged(
                                next,
                                photoText(original ?? undefined, locale),
                              )
                              setEditBases((current) => {
                                const result = { ...current, [key]: original }
                                if (reverted && !pending.includes(photo.id)) {
                                  delete result[key]
                                }
                                return result
                              })
                              setDrafts((current) => {
                                const result = { ...current, [key]: next }
                                if (reverted && !pending.includes(photo.id)) {
                                  delete result[key]
                                }
                                return result
                              })
                            }}
                          />
                        )
                      }}
                    />

                    <PersistenceControls
                      action={messages.persistence.savePhoto}
                      signature={
                        changed
                          ? JSON.stringify(
                              changedLocales(photo).map(
                                (locale) => drafts[photo.id + ':' + locale],
                              ),
                            )
                          : ''
                      }
                      pending={pending.includes(photo.id)}
                      blocked={pending.includes('collection')}
                      invalid={failures[photo.id] === messages.persistence.invalid}
                      failure={
                        failures[photo.id] === messages.persistence.invalid
                          ? undefined
                          : failures[photo.id]
                      }
                      onSave={(explicit) =>
                        run(photo.id, async () => {
                          for (const locale of changedLocales(photo)) {
                            const draft = drafts[`${photo.id}:${locale}`] || baseline(photo, locale)
                            const fields = { alt: draft.alt, caption: draft.caption || null }
                            const key = `${photo.id}:${locale}`
                            const previous =
                              key in editBases
                                ? editBases[key]
                                : locale === 'en'
                                  ? photo
                                  : localized[key]
                            const before =
                              previous?.translation.locale === locale
                                ? { alt: previous.alt, caption: previous.caption }
                                : { alt: null, caption: null }
                            let saved: Photo
                            try {
                              saved = (await saveFields(
                                draftPath(
                                  locale === 'en'
                                    ? `photos/${photo.id}`
                                    : `photos/${photo.id}/translations/${locale}`,
                                  owner,
                                ),
                                locale === 'en' ? { english: before } : before,
                                locale === 'en' ? { english: fields } : fields,
                                explicit,
                              )) as unknown as Photo
                            } catch (error) {
                              if (
                                validation.report(
                                  error,
                                  explicit,
                                  (path) => {
                                    const target = path.at(-1) ?? 'alt'
                                    if (explicit && (target === 'alt' || target === 'caption')) {
                                      setField(target)
                                      setPicked(photo.id)
                                    }
                                    return [key, target]
                                  },
                                  key,
                                )
                              ) {
                                throw new Error(messages.persistence.invalid, { cause: error })
                              }
                              throw error
                            }
                            validation.clear(key)
                            setEditBases((current) => ({ ...current, [key]: saved }))
                            setDrafts((current) => {
                              const next = { ...current }
                              const local = acknowledgedFields(
                                draft,
                                current[key] ?? baseline(photo, locale),
                                photoText(saved, locale),
                              )
                              if (photoTextChanged(local, photoText(saved, locale))) {
                                next[key] = local
                              } else {
                                delete next[key]
                              }
                              return next
                            })
                            if (locale === 'en') {
                              setItems((current) =>
                                current.map((item) => (item.id === photo.id ? saved : item)),
                              )
                            } else {
                              setLocalized((current) => ({
                                ...current,
                                [`${photo.id}:${locale}`]: saved,
                              }))
                            }
                          }
                        })
                      }
                    />
                    {photo.id === selectedPhoto && (
                      <>
                        <Stack direction="row" gap={1}>
                          {' '}
                          <Tooltip title={messages.galleryEarlier}>
                            <span>
                              <IconButton
                                aria-label={messages.galleryEarlier}
                                sx={{ minWidth: 44, minHeight: 44 }}
                                disabled={busy || selectedIndex === 0 || items.length !== total}
                                onClick={() => {
                                  move(selectedIndex, -1)
                                }}
                              >
                                <ArrowUp size={18} />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title={messages.galleryLater}>
                            <span>
                              <IconButton
                                aria-label={messages.galleryLater}
                                sx={{ minWidth: 44, minHeight: 44 }}
                                disabled={
                                  busy ||
                                  selectedIndex === items.length - 1 ||
                                  items.length !== total
                                }
                                onClick={() => {
                                  move(selectedIndex, 1)
                                }}
                              >
                                <ArrowDown size={18} />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </Stack>{' '}
                        {(busy ||
                          selectedIndex === 0 ||
                          selectedIndex === items.length - 1 ||
                          total !== items.length) && (
                          <Typography variant="caption">
                            {busy
                              ? messages.persistence.waitOperation
                              : total !== items.length
                                ? messages.persistence.loadAll
                                : [
                                    selectedIndex === 0 && messages.persistence.firstPhoto,
                                    selectedIndex === items.length - 1 &&
                                      messages.persistence.lastPhoto,
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                          </Typography>
                        )}
                      </>
                    )}
                    <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                      <Button
                        component="a"
                        href={`/api/admin/backend/photos/${photo.id}/original`}
                        download
                      >
                        {messages.galleryOriginal}
                      </Button>
                      <Button
                        variant="outlined"
                        color="error"

                        disabled={busy}
                        onClick={() => {
                          void remove(photo.id)
                        }}
                      >
                        {messages.hikeEditor.deletePhoto}
                      </Button>
                    </Stack>
                    {feedbackAt(photo.id)}
                  </Stack>
                </Box>
              )
            })}
          </Panel>
        </Panels>
        {items.length < total && (
          <Button
            disabled={busy}
            onClick={() => {
              void run('more', async () => {
                const pages = await fetchPages(hikeId, items.length, 100)
                const page = pages[0].page
                setLocalized((current) => mergePages(current, pages))
                setItems((current) => [...current, ...page.items])
                setTotal(page.total)
              })
            }}
          >
            {messages.galleryLoadMore}
          </Button>
        )}
        {failures.more && <AdminMessage severity="error" message={failures.more} />}
        {order && (
          <Button
            disabled={busy}
            onClick={() => {
              setOrder(null)
              setFailures((current) => ({ ...current, collection: '' }))
            }}
          >
            {messages.cancel}
          </Button>
        )}

        <PersistenceControls
          persisted={countKnown && total > 0}
          signature={order || uploads.length > 0 ? JSON.stringify([order, uploadSignature]) : ''}
          pending={pending.includes('collection')}
          blocked={busy || !countKnown}
          invalid={oversized}
          failure={failures.collection}
          waiting={failures.collection}
          action={messages.persistence.savePhotos}
          operation={
            uploadIndex
              ? messages.persistence.files
                  .replace('{current}', String(uploadIndex))
                  .replace('{total}', String(uploadTotal))
              : undefined
          }
          onSave={saveCollection}
        />
        {feedbackAt('')}
      </Stack>
    </EditorSection>
  )
}
