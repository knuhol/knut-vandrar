'use client'

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Button,
  Chip,
  Tooltip,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { IconCamera, IconLibraryPhoto, IconArrowUp, IconArrowDown } from '@tabler/icons-react'
import { UploadButton } from './UploadButton'
import { CoverAction, CoverBadge, type CoverState } from './GalleryCover'
import { PendingImageOperation } from './PendingImageOperation'
import { EditorActionRow } from './EditorActions'
import { Panel, PanelStack, MasterDetail, RecordEntry, listingScrollSx } from './EditorPanels'
import { DraftOwner, PersistenceControls, draftPath } from './PersistenceControls'

import { AdminMessage } from './AdminMessage'
import { useAdminFeedback } from './useAdminFeedback'
import { useExplicitFieldErrors } from './SectionSave'
import { EditorFieldRow } from './EditorFieldRow'
import { PendingUploadRow } from './PendingUploadRow'
import { ManagedTranslationField, ManagedTranslationScope } from './ManagedTranslationField'
import { ReadError } from './ReadError'
import { useAdminSectionRead, useEditorSections } from './EditorSections'
import { EditorSection } from './EditorSection'
import { useCollectionTranslationReadiness } from './useTranslationPoll'
import { adminColor } from '@/admin/palette'
import { isCommandEnter } from '@/admin/shortcuts'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { photoAccept, uploadLimits } from '@/admin/uploads'
import { api, ApiError, imageValidationError } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { photoText, photoTextChanged, type GalleryText } from '@/admin/galleryText'
import { galleryTextFields, gallerySection, record } from '@/admin/resources'
import type { getPhotos } from '@/api/hikes'

type PhotoPage = Awaited<ReturnType<typeof getPhotos>>
type Photo = PhotoPage['items'][number]
const featuredLimit = 3

function uploadError({ file, error }: { file: File; error?: string }) {
  return error || (file.size > uploadLimits.photo ? messages.galleryFileTooLarge : undefined)
}

function sameSelection(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((id) => right.includes(id))
}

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
  translationMissing,
  onDirtyChange,
  onWriteChange,
  savedCover,
  onCoverSaved,
}: {
  hikeId: string
  translationMissing?: boolean
  savedCover: string | null
  onCoverSaved?: () => void
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const [countKnown, setCountKnown] = useState(false)
  const { isExpanded } = useEditorSections()
  const translationReadiness = useCollectionTranslationReadiness(
    hikeId,
    'photos',
    isExpanded(gallerySection.title),
  )
  const { data: optionalTranslationsMissing, invalidate: refreshTranslationReadiness } =
    translationReadiness
  const {
    error: initialError,
    setError: setInitialError,
    retry: retryRead,
    revision: readRevision,
  } = useAdminSectionRead(gallerySection.title, countKnown)
  const [items, setItems] = useState<Photo[]>([])
  const [total, setTotal] = useState(0)
  const [savedFeatured, setSavedFeatured] = useState<string[]>([])
  const [featuredEdit, setFeaturedEdit] = useState<{ expected: string[]; ids: string[] }>()
  const [featuredConflict, setFeaturedConflict] = useState(false)
  const [drafts, setDrafts] = useState<Partial<Record<string, GalleryText>>>({})
  // Keep the comparison value from the first keystroke through list refreshes.
  const [editBases, setEditBases] = useState<Partial<Record<string, Photo | null>>>({})
  const validation = useExplicitFieldErrors('gallery')
  const owner = useContext(DraftOwner)
  const locks = useRef(new Set<string>())
  const [pending, setPending] = useState<string[]>([])
  const busy = pending.length > 0
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [uploads, setUploads] = useState<{ id: string; file: File; error?: string }[]>([])
  const [uploadIndex, setUploadIndex] = useState(0)
  const [uploadTotal, setUploadTotal] = useState(0)
  const invalidUpload = uploads.some((item) => uploadError(item))
  const validUploads = uploads.filter((item) => !uploadError(item))
  const uploadSignature = uploads.map((item) => item.id).join(',')

  const { feedback, show: setMessage } = useAdminFeedback()
  const [picked, setPicked] = useState<string>()
  const [targetsDirty, setTargetsDirty] = useState<Record<string, number>>({})
  const targetSaves = useRef(new Map<string, CaptureTargetEdits>())
  const reportTargets = useCallback((key: string, dirty: boolean) => {
    setTargetsDirty((current) =>
      !dirty && !current[key]
        ? current
        : { ...current, [key]: dirty ? (current[key] ?? 0) + 1 : 0 },
    )
  }, [])

  const translationScope = useMemo(
    () => ({
      id: '',
      onDirty: reportTargets,
      onWrite: onWriteChange,
      onSaved: refreshTranslationReadiness,
      register: (field: string, save: CaptureTargetEdits | null, photoId: string) => {
        const key = `${photoId}:${field}`
        if (save) {
          targetSaves.current.set(key, save)
        } else {
          targetSaves.current.delete(key)
        }
      },
    }),
    [reportTargets, onWriteChange, refreshTranslationReadiness],
  )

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
  const [coverId, setCoverId] = useState(savedCover)
  const [previousSavedCover, setPreviousSavedCover] = useState(savedCover)
  const [coverEdit, setCoverEdit] = useState<{ expected: string | null; photoId: string | null }>()
  const [coverConflict, setCoverConflict] = useState(false)
  const [generatingCover, setGeneratingCover] = useState(false)
  if (savedCover !== previousSavedCover) {
    setPreviousSavedCover(savedCover)
    setCoverId(savedCover)
  }
  const coverDirty = coverEdit !== undefined && coverEdit.photoId !== coverId

  function coverState(id: string): CoverState | undefined {
    if (id === coverId) {
      return 'saved'
    }
    if (coverDirty && id === coverEdit.photoId) {
      return 'pending'
    }
  }

  function cancelCoverEdit() {
    setCoverEdit(undefined)
    setCoverConflict(false)
    setFailures((current) => ({ ...current, collection: '' }))
  }

  async function stageCover(id: string) {
    const removing = id === coverId
    if (removing && owner && !(await confirmAdmin('image', messages.galleryCover.confirmRemoval))) {
      return
    }
    setCoverEdit({ expected: coverId, photoId: removing ? null : id })
    setCoverConflict(false)
    setFailures((current) => ({ ...current, collection: '' }))
  }

  function acceptCoverConflict(error: unknown) {
    if (error instanceof ApiError && error.status === 412) {
      const current = error.issues.find((issue) => issue.path[0] === 'cover')
      if (current) {
        setCoverId(typeof current.current === 'string' ? current.current : null)
        onCoverSaved?.()
        return true
      }
    }
    return false
  }

  const selectedCoverState = selectedPhoto ? coverState(selectedPhoto) : undefined
  const featured = featuredEdit?.ids ?? savedFeatured
  const featuredDirty = featuredEdit !== undefined && !sameSelection(featured, savedFeatured)
  const collectionDirty = Boolean(order) || uploads.length > 0 || coverDirty || featuredDirty
  const collectionCanSave = Boolean(order) || validUploads.length > 0 || coverDirty || featuredDirty
  const dirty = collectionDirty || items.some((photo) => changed(photo) || hasTargetEdits(photo.id))

  function toggleFeatured(id: string) {
    if (!featured.includes(id) && featured.length >= featuredLimit) {
      return
    }
    const ids = featured.includes(id) ? featured.filter((value) => value !== id) : [...featured, id]
    const expected = featuredEdit?.expected ?? savedFeatured
    setFeaturedEdit(sameSelection(ids, savedFeatured) ? undefined : { expected, ids })
    if (sameSelection(ids, savedFeatured)) {
      setFeaturedConflict(false)
    }
    setFailures((current) => ({ ...current, collection: '' }))
  }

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
          setSavedFeatured(page.featured_ids ?? [])
          setCountKnown(true)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setInitialError(error instanceof Error ? error.message : messages.loadFailed)
        }
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [hikeId, readRevision, setInitialError])

  function savePhoto(photo: Photo, explicit: boolean) {
    return run(photo.id, async () => {
      const draft = drafts[photo.id]
      const original = editBases[photo.id] || photo
      const targets = captureSectionTranslations(
        [...targetSaves.current].flatMap(([key, capture]) =>
          key.startsWith(photo.id + ':') ? [capture] : [],
        ),
      )
      const targetChanges = await targets.prepare()
      if ((draft && changed(photo)) || targetChanges.length > 0) {
        const submitted = draft ?? photoText(photo, 'en')
        let acknowledged: Photo
        try {
          acknowledged = (await saveFields(
            draftPath(`photos/${photo.id}`, owner),
            { english: { alt: original.alt, caption: original.caption } },
            {
              english: {
                alt: submitted.alt,
                caption: submitted.caption || null,
              },
            },
            explicit,
            photo,
            targetChanges,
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
        targets.accept(acknowledged)
        validation.clear(photo.id)
        setEditBases((current) => ({ ...current, [photo.id]: acknowledged }))
        setDrafts((current) => {
          const canonical = photoText(acknowledged, 'en')
          const local = acknowledgedFields(submitted, current[photo.id] ?? submitted, canonical)
          const next = { ...current, [photo.id]: local }
          if (!photoTextChanged(local, canonical)) {
            delete next[photo.id]
          }
          return next
        })
        setItems((current) => current.map((item) => (item.id === photo.id ? acknowledged : item)))
        refreshTranslationReadiness()
      }
    })
  }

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
    let featuredIds: string[]
    do {
      const page = await fetchPage(hikeId, loaded.length, 100)
      loaded.push(...page.items)
      count = page.total
      featuredIds = page.featured_ids ?? []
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
    setSavedFeatured(featuredIds)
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
  async function saveCollection(explicit: boolean) {
    if (!collectionCanSave) {
      return
    }
    if (
      coverDirty &&
      coverConflict &&
      (!explicit || !(await confirmAdmin('conflict', messages.galleryCover.confirmConflict)))
    ) {
      return
    }
    if (
      featuredDirty &&
      featuredConflict &&
      (!explicit || !(await confirmAdmin('conflict', messages.galleryFeatured.confirmConflict)))
    ) {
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
      if (validUploads.length > 0) {
        setUploadTotal(validUploads.length)
        let uploaded = false
        for (const [index, item] of validUploads.entries()) {
          setUploadIndex(index + 1)
          let saved: Photo
          try {
            saved = (await api(
              draftPath(`hikes/${hikeId}/photos?request_id=${item.id}`, owner),
              'POST',
              item.file,
            )) as unknown as Photo
          } catch (error) {
            const rejected = imageValidationError(error)
            if (!rejected) {
              throw error
            }
            setUploads((current) =>
              current.map((upload) =>
                upload.id === item.id ? { ...upload, error: rejected } : upload,
              ),
            )
            continue
          }
          uploaded = true
          setItems((current) =>
            current.some((photo) => photo.id === saved.id) ? current : [...current, saved],
          )
          setUploads((current) => current.filter((file) => file.id !== item.id))
          setTotal((current) => current + 1)
        }
        if (uploaded) {
          try {
            await refresh()
          } catch (error) {
            setMessage(error instanceof Error ? error.message : messages.loadFailed)
          }
        }
      }
      if (coverDirty) {
        setGeneratingCover(coverEdit.photoId !== null)
        setUploadIndex(0)
        try {
          const saved = record(
            await api(draftPath(`hikes/${hikeId}/photos/cover`, owner), 'PUT', {
              photo_id: coverEdit.photoId,
              expected: coverConflict ? coverId : coverEdit.expected,
            }),
          )
          setCoverId(typeof saved.photo_id === 'string' ? saved.photo_id : null)
          setCoverEdit(undefined)
          setCoverConflict(false)
          onCoverSaved?.()
        } catch (error) {
          if (acceptCoverConflict(error)) {
            setCoverConflict(true)
            throw new Error(messages.galleryCover.conflict, { cause: error })
          }
          throw error
        } finally {
          setGeneratingCover(false)
        }
      }
      if (featuredDirty) {
        try {
          const result = await api(draftPath(`hikes/${hikeId}/photos/featured`, owner), 'PUT', {
            ids: featuredEdit.ids,
            expected: featuredConflict ? savedFeatured : featuredEdit.expected,
          })
          setSavedFeatured(record(result).ids as string[])
          setFeaturedEdit(undefined)
          setFeaturedConflict(false)
        } catch (error) {
          if (error instanceof ApiError && error.status === 412) {
            const current = error.issues.find((issue) => issue.path[0] === 'featured')?.current
            if (Array.isArray(current)) {
              setSavedFeatured(current.filter((id): id is string => typeof id === 'string'))
              setFeaturedConflict(true)
              throw new Error(messages.galleryFeatured.conflict, { cause: error })
            }
          }
          throw error
        }
      }
    })
  }
  async function remove(id: string) {
    const wasCover = id === coverId
    if (
      await confirmAdmin(
        'delete',
        (wasCover
          ? messages.galleryDeleteCoverConfirmation
          : messages.galleryDeleteConfirmation
        ).replace('{name}', items.find((photo) => photo.id === id)?.alt || id),
        messages.deletionSubjects.photo,
      )
    ) {
      await run(id, async () => {
        try {
          await api(draftPath(`photos/${id}?was_cover=${String(wasCover)}`, owner), 'DELETE')
        } catch (error) {
          if (acceptCoverConflict(error)) {
            throw new Error(messages.galleryCover.deleteConflict, { cause: error })
          }
          throw error
        }
        if (wasCover) {
          setCoverId(null)
          onCoverSaved?.()
        }
        if (coverEdit?.photoId === id || (wasCover && coverEdit?.photoId === null)) {
          cancelCoverEdit()
        }
        setItems((current) => current.filter((photo) => photo.id !== id))
        setTotal((current) => current - 1)
        refreshTranslationReadiness()
        const remainingFeatured = savedFeatured.filter((photoId) => photoId !== id)
        const remainingDraft = featuredEdit?.ids.filter((photoId) => photoId !== id)
        setSavedFeatured(remainingFeatured)
        if (featuredEdit && remainingDraft && !sameSelection(remainingDraft, remainingFeatured)) {
          setFeaturedEdit({
            ids: remainingDraft,
            expected: featuredEdit.expected.filter((photoId) => photoId !== id),
          })
        } else {
          setFeaturedEdit(undefined)
          setFeaturedConflict(false)
        }
        setOrder((current) => {
          if (!current) {
            return null
          }
          const before = current.before.filter((photoId) => photoId !== id)
          const value = current.value.filter((photoId) => photoId !== id)
          return value.every((photoId, index) => photoId === before[index])
            ? null
            : { before, value }
        })
        await refresh(id)
      })
    }
  }

  function feedbackAt(target: string) {
    return feedback.message && feedback.target === target ? (
      <AdminMessage message={feedback.message} severity={feedback.severity} />
    ) : null
  }

  const countState = hikeCountState('photos', total)
  return (
    <EditorSection
      sectionId={gallerySection.title}
      title={messages[gallerySection.title]}
      progress={
        translationMissing
          ? 'missing'
          : countKnown && (total === 0 || optionalTranslationsMissing !== undefined)
            ? countState.progress
            : 'unknown'
      }
      optionalTranslationsMissing={total > 0 && optionalTranslationsMissing === true}
      summary={countKnown ? countState.summary : undefined}
      nestedDirty={dirty}
    >
      {initialError && <ReadError message={initialError} retry={retryRead} />}
      {translationReadiness.error && (
        <ReadError message={translationReadiness.error} retry={translationReadiness.refresh} />
      )}
      <PanelStack>
        <MasterDetail>
          <Panel
            dirty={collectionDirty}
            title={messages.hikeEditor.gallery}
            icon={IconLibraryPhoto}
            headingActions={
              countKnown && (
                <Typography variant="caption" color="text.secondary" role="status">
                  {messages.galleryFeatured.count
                    .replace('{count}', String(featured.length))
                    .replace('{limit}', String(featuredLimit))}
                </Typography>
              )
            }
          >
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
                error={uploadError(item)}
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
                const state = coverState(photo.id)
                const emphasis =
                  state === 'saved'
                    ? {
                        outline: adminColor('presentation', 'cover'),
                        tint: adminColor('presentation', 'coverTint'),
                        selectedTint: adminColor('presentation', 'coverSelectedTint'),
                      }
                    : state === 'pending'
                      ? {
                          outline: adminColor('persistence', 'unsaved'),
                          tint: adminColor('presentation', 'pendingTint'),
                          selectedTint: adminColor('presentation', 'pendingSelectedTint'),
                        }
                      : undefined
                return (
                  <RecordEntry
                    selected={active}
                    key={photo.id}
                    dirty={modified}
                    emphasis={emphasis}
                    onClick={() => {
                      setPicked(photo.id)
                    }}
                    thumbnail
                  >
                    <Box sx={{ position: 'relative' }}>
                      <Box
                        component="img"
                        loading="lazy"
                        src={'/api/admin/backend' + photo.thumbnail_url.slice(4)}
                        alt=""
                        sx={{ width: '100%', height: 80, display: 'block', objectFit: 'cover' }}
                      />
                      {state && <CoverBadge state={state} overlay />}
                      {featured.includes(photo.id) && (
                        <Chip
                          label={messages.galleryFeatured.badge}
                          variant="outlined"
                          sx={{
                            position: 'absolute',
                            bottom: 4,
                            left: 4,
                            color: 'text.secondary',
                            bgcolor: 'background.default',
                            '& .MuiChip-label': { px: 0.75 },
                          }}
                        />
                      )}
                    </Box>

                    <Typography variant="body2" component="span" noWrap sx={{ display: 'block' }}>
                      {index + 1}. {photo.alt}
                    </Typography>
                  </RecordEntry>
                )
              })}
            </Box>
          </Panel>
          <Panel
            formWidth="full"
            title={messages.hikeEditor.photoDetail}
            headingBadge={selectedCoverState && <CoverBadge state={selectedCoverState} />}
            icon={IconCamera}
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
              const isFeatured = featured.includes(photo.id)
              const atFeaturedLimit = !isFeatured && featured.length >= featuredLimit
              // Keep outstanding saves mounted when selecting another thumbnail.
              if (photo.id !== selectedPhoto && !modified && !pending.includes(photo.id)) {
                return null
              }
              return (
                <Box
                  key={photo.id}
                  hidden={photo.id !== selectedPhoto}
                  onKeyDown={(event) => {
                    if (
                      isCommandEnter(event) &&
                      event.target instanceof HTMLInputElement &&
                      modified &&
                      !pending.includes(photo.id) &&
                      !pending.includes('collection')
                    ) {
                      event.preventDefault()
                      event.stopPropagation()
                      void savePhoto(photo, true)
                    }
                  }}
                >
                  <Stack>
                    <ManagedTranslationScope.Provider value={translationScope}>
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
                              maxLength={galleryTextFields[textKey].maxLength}
                              editor={{
                                value: draft[textKey],
                                'data-field': photo.id + '.' + textKey,
                                error: Boolean(validation.issues[photo.id + '.' + textKey]),
                                helperText: validation.issues[photo.id + '.' + textKey],
                                slotProps: {
                                  htmlInput: {
                                    'aria-label': `${label} · ${messages.galleryLanguages.en}`,
                                    lang: 'en',
                                    maxLength: galleryTextFields[textKey].maxLength,
                                  },
                                },
                                onChange: (event) => {
                                  validation.clear(photo.id + '.' + textKey)
                                  setFailures((current) =>
                                    current[photo.id] ? { ...current, [photo.id]: '' } : current,
                                  )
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
                                },
                              }}
                            />
                          </Box>
                        )
                      })}
                    </ManagedTranslationScope.Provider>

                    <PersistenceControls
                      action={messages.persistence.savePhoto}
                      signature={
                        changed(photo) || hasTargetEdits(photo.id)
                          ? JSON.stringify([
                              drafts[photo.id],
                              Object.entries(targetsDirty).filter(([key]) =>
                                key.startsWith(photo.id + ':'),
                              ),
                            ])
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
                      onSave={(explicit) => savePhoto(photo, explicit)}
                    />
                    {photo.id === selectedPhoto && (
                      <>
                        <EditorActionRow>
                          <Tooltip title={messages.galleryEarlier}>
                            <span>
                              <IconButton
                                aria-label={messages.galleryEarlier}
                                disabled={busy || selectedIndex === 0 || items.length !== total}
                                onClick={() => {
                                  move(selectedIndex, -1)
                                }}
                              >
                                <IconArrowUp size={18} />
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
                                <IconArrowDown size={18} />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </EditorActionRow>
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
                        <EditorActionRow>
                          <Button
                            variant="outlined"
                            disabled={busy || atFeaturedLimit}
                            aria-describedby={
                              atFeaturedLimit ? `featured-limit-${photo.id}` : undefined
                            }
                            onClick={() => {
                              toggleFeatured(photo.id)
                            }}
                          >
                            {isFeatured
                              ? messages.galleryFeatured.remove
                              : messages.galleryFeatured.set}
                          </Button>
                          {atFeaturedLimit && (
                            <Typography
                              id={`featured-limit-${photo.id}`}
                              variant="caption"
                              color="text.secondary"
                            >
                              {messages.galleryFeatured.limit}
                            </Typography>
                          )}
                        </EditorActionRow>
                      </>
                    )}
                    <EditorActionRow>
                      <Button
                        component="a"
                        href={`/api/admin/backend/photos/${photo.id}/original`}
                        download
                      >
                        {messages.galleryOriginal}
                      </Button>
                      <CoverAction
                        active={photo.id === coverId}
                        disabled={
                          busy ||
                          (coverDirty && coverEdit.photoId === photo.id) ||
                          (coverDirty && coverEdit.photoId === null && photo.id === coverId)
                        }
                        onClick={() => void stageCover(photo.id)}
                      />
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
                setSavedFeatured(page.featured_ids ?? [])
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

        {coverDirty && coverEdit.photoId === null && (
          <PendingImageOperation
            label={messages.galleryCover.removalPending}
            pending={busy}
            onCancel={cancelCoverEdit}
          />
        )}

        <PersistenceControls
          persisted={countKnown && total > 0}
          signature={
            collectionDirty ? JSON.stringify([order, uploadSignature, coverEdit, featuredEdit]) : ''
          }
          pending={pending.includes('collection')}
          blocked={busy || !countKnown}
          invalid={invalidUpload}
          failure={failures.collection}
          waiting={
            failures.collection ||
            (!collectionCanSave && invalidUpload ? messages.persistence.invalid : undefined)
          }
          action={messages.persistence.savePhotos}
          operation={
            generatingCover
              ? messages.galleryCover.generating
              : uploadIndex && pending.includes('collection')
                ? messages.persistence.files
                    .replace('{current}', String(uploadIndex))
                    .replace('{total}', String(uploadTotal))
                : undefined
          }
          inlineActions={
            ((coverDirty && coverEdit.photoId !== null) ||
              (featuredDirty && failures.collection)) && (
              <>
                {coverDirty && coverEdit.photoId !== null && (
                  <Button disabled={busy} onClick={cancelCoverEdit}>
                    {messages.cancel}
                  </Button>
                )}
                {featuredDirty && failures.collection && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setFeaturedEdit(undefined)
                      setFeaturedConflict(false)
                      setFailures((current) => ({ ...current, collection: '' }))
                    }}
                  >
                    {messages.galleryFeatured.cancel}
                  </Button>
                )}
              </>
            )
          }
          onSave={saveCollection}
        />
        {feedbackAt('')}
      </PanelStack>
    </EditorSection>
  )
}
