'use client'

import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  Box,
  Button,
  Tooltip,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Camera, Images, Image as ImageIcon, ArrowUp, ArrowDown } from 'lucide-react'
import { UploadButton } from './UploadButton'
import { EditorActionRow } from './EditorActions'
import { EditingTextField } from './HikeWorkspace/EditingTextField'
import { Panel, MasterDetail, RecordEntry, listingScrollSx } from './EditorPanels'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { AdminMessage } from './AdminMessage'
import { useAdminFeedback } from './useAdminFeedback'
import { useExplicitFieldErrors } from './SectionSave'
import { EditorFieldRow } from './EditorFieldRow'
import { PendingUploadRow } from './PendingUploadRow'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
  type SaveTargetFields,
} from './ManagedTranslationField'
import { EditorSection } from './EditorSection'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { photoAccept, uploadLimits } from '@/admin/uploads'
import { api, ApiError } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { photoText, photoTextChanged, type GalleryText } from '@/admin/galleryText'
import { galleryTextFields, gallerySection, record } from '@/admin/resources'
import type { getPhotos } from '@/api/hikes'

type PhotoPage = Awaited<ReturnType<typeof getPhotos>>
type Photo = PhotoPage['items'][number]
async function fetchPage(hikeId: string, offset: number, limit: number, signal?: AbortSignal) {
  const value = await api(
    `hikes/${hikeId}/photos?locale=en&limit=${String(limit)}&offset=${String(offset)}`,
    'GET',
    undefined,
    signal,
  )
  if (!Array.isArray(record(value).items)) {
    throw new TypeError(messages.loadFailed)
  }
  return value as unknown as PhotoPage
}

export function GalleryEditor({
  hikeId,
  translationReadiness,
  onDirtyChange,
  onWriteChange,
  cover,
  coverDirty,
  coverSummary,
}: {
  hikeId: string
  translationReadiness?: React.ReactNode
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
  const [targetsDirty, setTargetsDirty] = useState<Record<string, boolean>>({})
  const targetSaves = useRef(new Map<string, SaveTargetFields>())
  const reportTargets = useCallback((key: string, dirty: boolean) => {
    setTargetsDirty((current) => (current[key] === dirty ? current : { ...current, [key]: dirty }))
  }, [])

  function hasTargetEdits(id: string) {
    return Object.entries(targetsDirty).some(([key, dirty]) => dirty && key.startsWith(id + ':'))
  }
  function changed(photo: Photo) {
    const draft = drafts[photo.id]
    return (
      draft !== undefined && photoTextChanged(draft, photoText(editBases[photo.id] ?? photo, 'en'))
    )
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
  const collectionDirty = Boolean(order) || uploads.length > 0
  const dirty = collectionDirty || items.some((photo) => changed(photo) || hasTargetEdits(photo.id))

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const page = await fetchPage(hikeId, 0, 24, controller.signal)
        if (!controller.signal.aborted) {
          setItems(page.items)
          setTotal(page.total)
          setCountKnown(true)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      controller.abort()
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
      const page = await fetchPage(hikeId, loaded.length, 100)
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
          (changed(photo) || hasTargetEdits(photo.id)) &&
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
      {...(translationReadiness && { progress: 'missing' as const })}
      summary={[coverSummary, countKnown && hikeCountState('photos', total).summary]
        .filter(Boolean)
        .join(' · ')}
      nestedDirty={dirty || coverDirty}
    >
      <Stack gap={1.5}>
        {translationReadiness}
        <Panel dirty={coverDirty} title={messages.hikeEditor.cover} icon={ImageIcon}>
          <EditorFieldRow>{cover}</EditorFieldRow>
        </Panel>
        <MasterDetail>
          <Panel dirty={collectionDirty} title={messages.hikeEditor.gallery} icon={Images}>
            <UploadButton
              label={messages.galleryUpload}
              multiple
              disabled={busy}
              accept={photoAccept}
              onFiles={(files) => {
                setUploads((previous) => [
                  ...previous,
                  ...files.map((file) => ({ id: crypto.randomUUID(), file })),
                ])
                setFailures((previous) => ({ ...previous, collection: '' }))
              }}
            />
            <details>
              <summary>{messages.hikeEditor.uploadHelp}</summary>
              {messages.galleryHelp}
            </details>
            {uploads.map((item) => (
              <PendingUploadRow
                key={item.id}
                name={item.file.name}
                error={
                  item.file.size > uploadLimits.photo ? messages.galleryFileTooLarge : undefined
                }
                pending={busy}
                onRemove={() => {
                  setFailures((current) => ({ ...current, collection: '' }))
                  setUploads((current) => current.filter((file) => file.id !== item.id))
                }}
              />
            ))}

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill,minmax(min(7rem,100%),1fr))',
                alignContent: 'start',
                gap: 0.75,
                ...listingScrollSx,
                py: 0.5,
              }}
            >
              {ordered.map((photo, index) => {
                const modified = changed(photo) || hasTargetEdits(photo.id)
                const active = photo.id === selectedPhoto
                return (
                  <RecordEntry
                    selected={active}
                    key={photo.id}
                    dirty={modified}
                    onClick={() => {
                      setPicked(photo.id)
                    }}
                    thumbnail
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
                  </RecordEntry>
                )
              })}
            </Box>
          </Panel>
          <Panel
            formWidth="wide"
            title={messages.hikeEditor.photoDetail}
            icon={Camera}
            dirty={Boolean(
              selectedRecord && (changed(selectedRecord) || hasTargetEdits(selectedRecord.id)),
            )}
          >
            <EditorFieldRow>
              <TextField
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

            {ordered.map((photo) => {
              const modified = changed(photo) || hasTargetEdits(photo.id)
              // Keep outstanding saves mounted when selecting another thumbnail.
              if (photo.id !== selectedPhoto && !modified && !pending.includes(photo.id)) {
                return null
              }
              return (
                <Box key={photo.id} hidden={photo.id !== selectedPhoto}>
                  <Stack spacing={2}>
                    <ManagedTranslationScope.Provider
                      value={{
                        id: photo.id,
                        onDirty: reportTargets,
                        onWrite: onWriteChange,
                        register: (fieldType, save) => {
                          const key = `${photo.id}:${fieldType}`
                          if (save) {
                            targetSaves.current.set(key, save)
                          } else {
                            targetSaves.current.delete(key)
                          }
                        },
                      }}
                    >
                      {(['alt', 'caption'] as const).map((textKey) => {
                        const saved = photoText(photo, 'en')
                        const draft = drafts[photo.id] || saved
                        const label = messages[galleryTextFields[textKey].label]
                        return (
                          <Box key={textKey} hidden={textKey !== field}>
                            <ManagedTranslationField
                              field={'photo.' + textKey}
                              long={false}
                              id={photo.id}
                              label={label}
                              sourceValue={draft[textKey]}
                              maxLength={galleryTextFields[textKey].maxLength}
                              editor={
                                <EditingTextField
                                  fullWidth
                                  value={draft[textKey]}
                                  data-field={photo.id + '.' + textKey}
                                  error={Boolean(validation.issues[photo.id + '.' + textKey])}
                                  helperText={validation.issues[photo.id + '.' + textKey]}
                                  slotProps={{
                                    htmlInput: {
                                      'aria-label': `${label} · ${messages.galleryLanguages.en}`,
                                      lang: 'en',
                                      maxLength: galleryTextFields[textKey].maxLength,
                                    },
                                  }}
                                  onChange={(event) => {
                                    validation.clear(photo.id + '.' + textKey)
                                    setFailures((current) => ({ ...current, [photo.id]: '' }))
                                    const next = { ...draft, [textKey]: event.target.value }
                                    setEditBases((current) => ({
                                      ...current,
                                      [photo.id]: current[photo.id] || photo,
                                    }))
                                    setDrafts((current) => {
                                      const result = { ...current, [photo.id]: next }
                                      if (
                                        !photoTextChanged(
                                          next,
                                          photoText(editBases[photo.id] || photo, 'en'),
                                        ) &&
                                        !pending.includes(photo.id)
                                      ) {
                                        delete result[photo.id]
                                      }
                                      return result
                                    })
                                  }}
                                />
                              }
                            />
                          </Box>
                        )
                      })}
                    </ManagedTranslationScope.Provider>

                    <PersistenceControls
                      action={messages.persistence.savePhoto}
                      signature={changed(photo) ? JSON.stringify(drafts[photo.id]) : ''}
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
                          const draft = drafts[photo.id]
                          const original = editBases[photo.id] || photo
                          let acknowledgedText: ReturnType<typeof photoText> | undefined
                          if (draft && changed(photo)) {
                            let acknowledged: Photo
                            try {
                              acknowledged = (await saveFields(
                                draftPath(`photos/${photo.id}`, owner),
                                { english: { alt: original.alt, caption: original.caption } },
                                { english: { alt: draft.alt, caption: draft.caption || null } },
                                explicit,
                              )) as unknown as Photo
                            } catch (error) {
                              if (
                                validation.report(
                                  error,
                                  explicit,
                                  (path) => {
                                    const key = path.at(-1) ?? 'alt'
                                    if (explicit && (key === 'alt' || key === 'caption')) {
                                      setField(key)
                                      setPicked(photo.id)
                                    }
                                    return [photo.id, key]
                                  },
                                  photo.id,
                                )
                              ) {
                                throw new Error(messages.persistence.invalid, { cause: error })
                              }
                              throw error
                            }
                            acknowledgedText = photoText(acknowledged, 'en')
                            validation.clear(photo.id)
                            setEditBases((current) => ({ ...current, [photo.id]: acknowledged }))
                            setDrafts((current) => {
                              const canonical = photoText(acknowledged, 'en')
                              const local = acknowledgedFields(
                                draft,
                                current[photo.id] ?? draft,
                                canonical,
                              )
                              const next = { ...current, [photo.id]: local }
                              if (!photoTextChanged(local, canonical)) {
                                delete next[photo.id]
                              }
                              return next
                            })
                            setItems((current) =>
                              current.map((item) => (item.id === photo.id ? acknowledged : item)),
                            )
                          }
                          if (explicit) {
                            for (const [key, save] of [...targetSaves.current]) {
                              if (
                                key.startsWith(photo.id + ':') &&
                                !(await save(
                                  acknowledgedText ? photo.id : undefined,
                                  key.endsWith('.caption')
                                    ? draft?.caption !== photoText(original, 'en').caption
                                      ? acknowledgedText?.caption
                                      : undefined
                                    : draft?.alt !== original.alt
                                      ? acknowledgedText?.alt
                                      : undefined,
                                ))
                              ) {
                                break
                              }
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
                    <EditorActionRow inline>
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
                    </EditorActionRow>
                    {feedbackAt(photo.id)}
                  </Stack>
                </Box>
              )
            })}
          </Panel>
        </MasterDetail>
        {items.length < total && (
          <Button
            disabled={busy}
            onClick={() => {
              void run('more', async () => {
                const page = await fetchPage(hikeId, items.length, 100)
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
