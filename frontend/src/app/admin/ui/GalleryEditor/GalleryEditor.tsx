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
import { RelationshipPanel } from '../EntityList/Relations/Relations'
import { UploadButton } from '../UploadButton/UploadButton'
import { CoverAction, CoverBadge, type CoverState } from '../GalleryCover/GalleryCover'
import { PendingImageOperation } from '../PendingImageOperation/PendingImageOperation'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { Panel, PanelStack, MasterDetail, RecordEntry } from '../EditorPanels/EditorPanels'
import {
  DraftOwner,
  PersistenceControls,
  draftPath,
} from '../PersistenceControls/PersistenceControls'

import { AdminMessage } from '../AdminMessage/AdminMessage'
import { useAdminFeedback } from '../useAdminFeedback'
import { useExplicitFieldErrors } from '../SectionSave'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'
import { PendingUploadRow } from '../PendingUploadRow/PendingUploadRow'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
} from '../ManagedTranslationField/ManagedTranslationField'
import { ReadError } from '../ReadError'
import { useAdminSectionRead, useEditorSections } from '../EditorSections/EditorSections'
import { EditorSection } from '../EditorSection/EditorSection'
import { useCollectionTranslationReadiness } from '../useTranslationPoll'
import styles from './GalleryEditor.module.scss'
import { EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import { adminColor } from '@/admin/palette'
import { isCommandEnter } from '@/admin/shortcuts'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { confirmAdmin } from '@/admin/confirm'
import { acknowledgedFields } from '@/admin/persistence'
import { hikeCountState } from '@/admin/hikeWorkflow'

import { PHOTO_ACCEPT, uploadLimits } from '@/admin/uploads'
import { api, ApiError, imageValidationError } from '@/admin/client'
import { saveFields } from '@/admin/saveFields'
import messages from '@/admin/messages/en.json'
import { photoText, photoTextChanged, type GalleryText } from '@/admin/galleryText'
import { galleryTextFields, gallerySection, record } from '@/admin/resources'
import type { getPhotos } from '@/api/hikes'

type HikePage = Awaited<ReturnType<typeof getPhotos>>
type Photo = Omit<HikePage['items'][number], 'hike_id'> & {
  hike_id?: string | null
  hike_title?: string | null
  source_id?: string | null
  available?: boolean
  pending_publication?: boolean
  visible?: boolean
}
type PhotoPage = Omit<HikePage, 'items'> & { items: Photo[]; cover_id?: string | null }
type PhotoOrder = { before: string[]; value: string[]; beforeVisible?: string[] }
type CoverEdit = { expected: string | null; photoId: string | null }
type FeaturedEdit = { expected: string[]; ids: string[] }
const FEATURED_LIMIT = 3

function uploadError({ file, error }: { file: File; error?: string }) {
  return error || (file.size > uploadLimits.photo ? messages.galleryFileTooLarge : undefined)
}

function sameSelection(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((id) => right.includes(id))
}

async function fetchPage(basePath: string, offset: number, limit: number, signal?: AbortSignal) {
  const value = await api(
    `${basePath}?locale=${EDITORIAL_SOURCE_LOCALE}&limit=${String(limit)}&offset=${String(offset)}`,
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
  location = false,
  hikeId,
  sourceMissing,
  onDirtyChange,
  onWriteChange,
  savedCover,
  onCoverSaved,
}: {
  location?: boolean
  hikeId: string
  sourceMissing?: boolean
  savedCover: string | null
  onCoverSaved?: () => void
  onWriteChange?: (started: boolean) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const basePath = `${location ? 'locations' : 'hikes'}/${hikeId}/photos`
  const photoPath = location ? basePath : 'photos'
  const [countKnown, setCountKnown] = useState(false)
  const { isExpanded } = useEditorSections()
  // Keep the collapsed section count without walking every linked hike's photos.
  const [summaryKnown, setSummaryKnown] = useState(false)
  const summaryOnly = location && !countKnown && !isExpanded(gallerySection.title)
  const translationReadiness = useCollectionTranslationReadiness(
    location ? null : hikeId,
    'photos',
    !location && isExpanded(gallerySection.title),
  )
  const { data: translationsMissing, invalidate: refreshTranslationReadiness } =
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
  const [featuredEdit, setFeaturedEdit] = useState<FeaturedEdit>()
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
      draft !== undefined &&
      photoTextChanged(draft, photoText(editBases[photo.id] ?? photo, EDITORIAL_SOURCE_LOCALE))
    )
  }

  const [order, setOrder] = useState<PhotoOrder | null>(null)
  const byId = new Map(items.map((item) => [item.id, item]))
  const orderIds = new Set(order?.value)
  const ordered = order
    ? [
        ...order.value.flatMap((id) => byId.get(id) ?? []),
        ...items.filter((item) => !orderIds.has(item.id)),
      ]
    : items
  const [field, setField] = useState<keyof GalleryText>('alt')
  const [galleryOrder, setGalleryOrder] = useState(false)
  const viewSwitch = useRef<HTMLButtonElement>(null)
  const [coverId, setCoverId] = useState(savedCover)
  const [previousSavedCover, setPreviousSavedCover] = useState(savedCover)
  const [coverEdit, setCoverEdit] = useState<CoverEdit>()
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

  const featured = featuredEdit?.ids ?? savedFeatured
  const featuredDirty = featuredEdit !== undefined && !sameSelection(featured, savedFeatured)
  type VisibilityEdit = { visible: boolean; was_cover?: boolean; was_featured?: boolean }
  const [visibility, setVisibility] = useState<Partial<Record<string, VisibilityEdit>>>({})
  const visibilityChanges = items.flatMap((photo) => {
    const edit = visibility[photo.id]
    if (!edit || edit.visible === photo.visible) {
      return []
    }

    return [{ id: photo.id, source_id: photo.source_id ?? null, ...edit }]
  })
  function shown(photo: Photo) {
    return visibility[photo.id]?.visible ?? photo.visible ?? true
  }
  const selectable = galleryOrder
    ? ordered.filter((photo) => shown(photo) && photo.available !== false)
    : ordered
  const selectedRecord = selectable.find((photo) => photo.id === picked) ?? selectable.at(0)
  const selectedPhoto = selectedRecord?.id
  const selectedCoverState = selectedPhoto ? coverState(selectedPhoto) : undefined
  const selectedIndex = selectable.findIndex((photo) => photo.id === selectedPhoto)

  function toggleVisibility(photo: Photo) {
    const visible = !shown(photo)
    const edit = visible
      ? { visible }
      : { visible, was_cover: coverId === photo.id, was_featured: savedFeatured.includes(photo.id) }
    setVisibility((current) => ({ ...current, [photo.id]: edit }))
    if (!visible) {
      // The selected details disappear when hidden in Gallery order.
      if (galleryOrder) {
        viewSwitch.current?.focus()
      }
      if (coverEdit?.photoId === photo.id) {
        cancelCoverEdit()
      }
      if (featured.includes(photo.id)) {
        toggleFeatured(photo.id)
      }
    }
    setFailures((current) => ({ ...current, collection: '' }))
  }
  const collectionDirty =
    visibilityChanges.length > 0 ||
    Boolean(order) ||
    uploads.length > 0 ||
    coverDirty ||
    featuredDirty
  const collectionCanSave =
    visibilityChanges.length > 0 ||
    Boolean(order) ||
    validUploads.length > 0 ||
    coverDirty ||
    featuredDirty
  const dirty = collectionDirty || items.some((photo) => changed(photo) || hasTargetEdits(photo.id))

  function toggleFeatured(id: string) {
    if (!featured.includes(id) && featured.length >= FEATURED_LIMIT) {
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
        let limit = location ? 100 : 24
        if (summaryOnly) {
          limit = 1
        }
        const page = await fetchPage(basePath, 0, limit, controller.signal)
        if (summaryOnly && !controller.signal.aborted) {
          setTotal(page.total)
          setCoverId(page.cover_id ?? null)
          setSummaryKnown(true)

          return
        }
        // Both Location views need the complete sequence, including hidden slots.
        while (location && page.items.length < page.total && !controller.signal.aborted) {
          const next = await fetchPage(basePath, page.items.length, 100, controller.signal)
          if (next.items.length === 0) {
            break
          }
          page.items.push(...next.items)
          page.total = next.total
        }
        if (!controller.signal.aborted) {
          setItems(page.items)
          setTotal(page.total)
          setSavedFeatured(page.featured_ids ?? [])
          if (page.cover_id !== undefined) {
            setCoverId(page.cover_id)
          }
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
  }, [basePath, location, owner, readRevision, setInitialError, summaryOnly])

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
        const submitted = draft ?? photoText(photo, EDITORIAL_SOURCE_LOCALE)
        let acknowledged: Photo
        try {
          acknowledged = (await saveFields(
            draftPath(
              `${photoPath}/${photo.id}${photo.source_id ? '?source_id=' + photo.source_id : ''}`,
              owner,
            ),
            { source: { alt: original.alt, caption: original.caption } },
            {
              source: {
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
          const canonical = photoText(acknowledged, EDITORIAL_SOURCE_LOCALE)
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
      const page = await fetchPage(basePath, loaded.length, 100)
      if (page.cover_id !== undefined) {
        setCoverId(page.cover_id)
      }
      loaded.push(...page.items)
      count = page.total
      featuredIds = page.featured_ids ?? []
      if (page.items.length === 0) {
        break
      }
    } while (loaded.length < (location ? count : Math.min(count, Math.max(items.length, 24))))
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
    // Swap only the two visible neighbours in the full sequence. Hidden slots stay fixed.
    const from = ordered.indexOf(selectable[index])
    const to = ordered.indexOf(selectable[index + direction])
    const value = ordered.map((item) => item.id)
    value[from] = ordered[to].id
    value[to] = ordered[from].id
    setPicked(value[to])
    const before = order?.before ?? items.map((item) => item.id)
    // Keep the original visibility through conflict refreshes. Unsaved toggles apply after order.
    let beforeVisible = order?.beforeVisible
    if (location && !beforeVisible) {
      beforeVisible = items
        .filter((item) => item.visible && item.available !== false)
        .map((item) => item.id)
    }
    setOrder(
      value.every((id, index_) => id === before[index_]) ? null : { before, value, beforeVisible },
    )
  }

  async function saveOrder(pendingOrder: PhotoOrder) {
    try {
      await api(draftPath(`${basePath}/order`, owner), 'PUT', {
        ids: pendingOrder.value,
        expected: pendingOrder.before,
        ...(location && { expected_visible: pendingOrder.beforeVisible }),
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

  async function uploadPhotos() {
    setUploadTotal(validUploads.length)
    let uploaded = false
    for (const [index, item] of validUploads.entries()) {
      setUploadIndex(index + 1)
      let saved: Photo
      try {
        saved = (await api(
          draftPath(`${basePath}?request_id=${item.id}`, owner),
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
    if (uploaded && !location) {
      try {
        await refresh()
      } catch (error) {
        setMessage(error instanceof Error ? error.message : messages.loadFailed)
      }
    }
  }

  async function saveCover(edit: CoverEdit) {
    setGeneratingCover(edit.photoId !== null)
    setUploadIndex(0)
    try {
      const saved = record(
        await api(draftPath(`${basePath}/cover`, owner), 'PUT', {
          photo_id: edit.photoId,
          expected: coverConflict ? coverId : edit.expected,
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

  async function saveFeatured(edit: FeaturedEdit) {
    try {
      const result = await api(draftPath(`${basePath}/featured`, owner), 'PUT', {
        ids: edit.ids,
        expected: featuredConflict ? savedFeatured : edit.expected,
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

  async function saveSelection() {
    setGeneratingCover(Boolean(coverEdit?.photoId))
    try {
      await api(draftPath(`${basePath}/selection`, owner), 'PUT', {
        visibility: visibilityChanges,
        cover: coverDirty
          ? { photo_id: coverEdit.photoId, expected: coverConflict ? coverId : coverEdit.expected }
          : null,
        featured: featuredDirty
          ? { ids: featured, expected: featuredConflict ? savedFeatured : featuredEdit.expected }
          : null,
      })
      // A successful selection writes these values together, without changing gallery order.
      setItems((current) =>
        current.map((photo) => {
          const edit = visibility[photo.id]

          return edit ? { ...photo, visible: edit.visible } : photo
        }),
      )
      if (coverDirty) {
        setCoverId(coverEdit.photoId)
      } else if (coverId && visibility[coverId]?.visible === false) {
        setCoverId(null)
      }
      setSavedFeatured(featured)
      setVisibility({})
      setCoverEdit(undefined)
      setFeaturedEdit(undefined)
      setCoverConflict(false)
      setFeaturedConflict(false)
      onCoverSaved?.()
    } catch (error) {
      if (acceptCoverConflict(error)) {
        setCoverConflict(true)
        throw new Error(messages.galleryCover.conflict, { cause: error })
      }
      if (error instanceof ApiError && error.status === 412) {
        if (visibilityChanges.length > 0 && typeof error.detail === 'string') {
          throw new Error(error.detail, { cause: error })
        }
        const current = error.issues.find((issue) => issue.path[0] === 'featured')?.current
        if (Array.isArray(current)) {
          setSavedFeatured(current.filter((id): id is string => typeof id === 'string'))
          setFeaturedConflict(true)
          throw new Error(messages.galleryFeatured.conflict, { cause: error })
        }
      }
      throw error
    } finally {
      setGeneratingCover(false)
    }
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
        await saveOrder(order)
      }
      if (validUploads.length > 0) {
        await uploadPhotos()
      }
      if (location) {
        if (visibilityChanges.length > 0 || coverDirty || featuredDirty) {
          await saveSelection()
        }
        return
      }
      if (coverDirty) {
        await saveCover(coverEdit)
      }
      if (featuredDirty) {
        await saveFeatured(featuredEdit)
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
          await api(draftPath(`${photoPath}/${id}?was_cover=${String(wasCover)}`, owner), 'DELETE')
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
            : {
                before,
                value,
                beforeVisible: current.beforeVisible?.filter((photoId) => photoId !== id),
              }
        })
        if (!location) {
          await refresh(id)
        }
      })
    }
  }

  function feedbackAt(target: string) {
    return feedback.message && feedback.target === target ? (
      <AdminMessage message={feedback.message} severity={feedback.severity} />
    ) : null
  }

  const countState = hikeCountState('photos', total)

  let galleryProgress
  if (location && (summaryKnown || countKnown)) {
    galleryProgress = countState.progress
  } else if (sourceMissing) {
    galleryProgress = 'missing' as const
  } else if (countKnown && (total === 0 || translationsMissing !== undefined)) {
    galleryProgress = countState.progress
  } else {
    galleryProgress = 'unknown' as const
  }

  function thumbnails(group: Photo[]) {
    if (location && group.length === 0) {
      return null
    }

    return (
      <Box className={styles.gallery}>
        {group.map((photo, index) => {
          const modified = changed(photo) || hasTargetEdits(photo.id)
          const active = photo.id === selectedPhoto
          const state = coverState(photo.id)

          let emphasis
          if (state === 'saved') {
            emphasis = {
              outline: adminColor('presentation', 'cover'),
              tint: adminColor('presentation', 'coverTint'),
              selectedTint: adminColor('presentation', 'coverSelectedTint'),
            }
          } else if (state === 'pending') {
            emphasis = {
              outline: adminColor('persistence', 'unsaved'),
              tint: adminColor('presentation', 'pendingTint'),
              selectedTint: adminColor('presentation', 'pendingSelectedTint'),
            }
          }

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
              <Box className={styles.preview}>
                <Box
                  component="img"
                  loading="lazy"
                  src={'/api/admin/backend' + photo.thumbnail_url.slice(4)}
                  alt=""
                  className={styles.thumbnail}
                  data-hidden={!shown(photo) || undefined}
                />
                {state && <CoverBadge state={state} overlay />}
                {featured.includes(photo.id) && (
                  <Chip
                    label={messages.galleryFeatured.badge}
                    variant="outlined"
                    className={styles.featured}
                  />
                )}
              </Box>

              <Typography variant="body2" component="span" noWrap className={styles.caption}>
                {index + 1}. {photo.alt}
              </Typography>
              {galleryOrder && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  component="span"
                  className={styles.caption}
                >
                  {photo.source_id
                    ? messages.locationGallery.linkedSource
                    : messages.locationGallery.uploadSource}
                </Typography>
              )}
            </RecordEntry>
          )
        })}
      </Box>
    )
  }
  const featuredCount = countKnown && (
    <Typography variant="caption" color="text.secondary" role="status">
      {messages.galleryFeatured.count
        .replace('{count}', String(featured.length))
        .replace('{limit}', String(FEATURED_LIMIT))}
    </Typography>
  )
  let operationLabel
  if (generatingCover) {
    operationLabel = messages.galleryCover.generating
  } else if (uploadIndex && pending.includes('collection')) {
    operationLabel = messages.persistence.files
      .replace('{current}', String(uploadIndex))
      .replace('{total}', String(uploadTotal))
  }

  return (
    <EditorSection
      sectionId={gallerySection.title}
      title={location ? messages.contentResources.photos : messages[gallerySection.title]}
      progress={galleryProgress}
      translationsMissing={total > 0 && translationsMissing === true}
      summary={summaryKnown || countKnown ? countState.summary : undefined}
      nestedDirty={dirty}
    >
      {initialError && <ReadError message={initialError} retry={retryRead} />}
      {translationReadiness.error && (
        <ReadError message={translationReadiness.error} retry={translationReadiness.refresh} />
      )}
      <PanelStack>
        <MasterDetail>
          <Panel
            entity="hike"
            dirty={location ? undefined : collectionDirty}
            title={messages.hikeEditor.gallery}
            icon={IconLibraryPhoto}
            headingAdornment={
              location &&
              countKnown && (
                <Box className={styles.viewSwitch}>
                  <Button
                    ref={viewSwitch}
                    variant="outlined"
                    onClick={() => {
                      setGalleryOrder(!galleryOrder)
                    }}
                  >
                    {galleryOrder
                      ? messages.locationGallery.bySource
                      : messages.locationGallery.order}
                  </Button>
                </Box>
              )
            }
            headingActions={featuredCount}
          >
            {galleryOrder && (
              <>
                <Typography variant="caption" color="text.secondary">
                  {messages.locationGallery.visibleOnly}
                </Typography>
                {thumbnails(selectable)}
              </>
            )}
            {location && !galleryOrder && (
              <>
                <Typography variant="subtitle2">{messages.locationGallery.linked}</Typography>
                {thumbnails(ordered.filter((photo) => photo.source_id))}
                <Typography variant="subtitle2">{messages.locationGallery.uploaded}</Typography>
              </>
            )}
            <UploadButton
              label={messages.galleryUpload}
              multiple
              disabled={busy}
              accept={PHOTO_ACCEPT}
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

            {!galleryOrder && thumbnails(ordered.filter((photo) => !photo.source_id))}
          </Panel>
          <Panel
            entity="hike"
            formWidth="full"
            title={messages.hikeEditor.photoDetail}
            headingBadge={selectedCoverState && <CoverBadge state={selectedCoverState} />}
            icon={IconCamera}
            dirty={Boolean(
              selectedRecord && (changed(selectedRecord) || hasTargetEdits(selectedRecord.id)),
            )}
          >
            {selectedRecord?.source_id && selectedRecord.hike_id && (
              <Box className={styles.source}>
                <RelationshipPanel
                  links={[
                    {
                      entity: 'hike',
                      id: selectedRecord.hike_id,
                      name: selectedRecord.hike_title ?? null,
                    },
                  ]}
                />
              </Box>
            )}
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
              const atFeaturedLimit = !isFeatured && featured.length >= FEATURED_LIMIT
              // Keep outstanding saves mounted when selecting another thumbnail.
              if (photo.id !== selectedPhoto && !modified && !pending.includes(photo.id)) {
                return null
              }

              let reorderHint
              if (busy) {
                reorderHint = messages.persistence.waitOperation
              } else if (total !== items.length) {
                reorderHint = messages.persistence.loadAll
              } else {
                reorderHint = [
                  selectedIndex === 0 && messages.persistence.firstPhoto,
                  selectedIndex === selectable.length - 1 && messages.persistence.lastPhoto,
                ]
                  .filter(Boolean)
                  .join(' ')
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
                        const saved = photoText(photo, EDITORIAL_SOURCE_LOCALE)
                        const draft = drafts[photo.id] || saved
                        const label = messages[galleryTextFields[textKey].label]

                        return (
                          <Box key={textKey} hidden={textKey !== field}>
                            <ManagedTranslationField
                              field={(location ? 'location_photo.' : 'photo.') + textKey}
                              sourceId={photo.source_id}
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
                                    'aria-label': `${label} · ${messages.galleryLanguages[EDITORIAL_SOURCE_LOCALE]}`,
                                    lang: EDITORIAL_SOURCE_LOCALE,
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
                                        photoText(
                                          editBases[photo.id] || photo,
                                          EDITORIAL_SOURCE_LOCALE,
                                        ),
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
                        {(!location || galleryOrder) && (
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
                                      selectedIndex === selectable.length - 1 ||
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
                              selectedIndex === selectable.length - 1 ||
                              total !== items.length) && (
                              <Typography variant="caption">{reorderHint}</Typography>
                            )}
                          </>
                        )}
                        <EditorActionRow>
                          {location && (
                            <Button
                              variant="outlined"
                              color="warning"
                              disabled={busy || photo.available === false}
                              onClick={() => {
                                toggleVisibility(photo)
                              }}
                            >
                              {shown(photo)
                                ? messages.locationGallery.hide
                                : messages.locationGallery.show}
                            </Button>
                          )}
                          <Button
                            variant="outlined"
                            disabled={busy || !shown(photo) || atFeaturedLimit}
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
                          {photo.pending_publication && (
                            <Typography variant="caption">
                              {messages.locationGallery.pendingPublication}
                            </Typography>
                          )}
                          {photo.available === false && (
                            <Typography variant="caption">
                              {messages.locationGallery.unavailable}
                            </Typography>
                          )}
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
                        href={`/api/admin/backend/${photo.source_id ? 'photos' : photoPath}/${photo.source_id ?? photo.id}/original`}
                        download
                      >
                        {messages.galleryOriginal}
                      </Button>
                      <CoverAction
                        active={photo.id === coverId}
                        disabled={
                          busy ||
                          !shown(photo) ||
                          (coverDirty && coverEdit.photoId === photo.id) ||
                          (coverDirty && coverEdit.photoId === null && photo.id === coverId)
                        }
                        onClick={() => void stageCover(photo.id)}
                      />
                      {!photo.source_id && (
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
                      )}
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
                const page = await fetchPage(basePath, items.length, 100)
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
            collectionDirty
              ? JSON.stringify([order, uploadSignature, coverEdit, featuredEdit, visibilityChanges])
              : ''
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
          operation={operationLabel}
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
