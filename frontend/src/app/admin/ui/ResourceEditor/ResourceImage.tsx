import { useCallback, useMemo, useState } from 'react'
import { Button, Stack } from '@mui/material'

import { EditorActionRow } from '../EditorActions/EditorActions'
import { Panel } from '../EditorPanels/EditorPanels'
import { ImagePreview } from '../ImagePreview/ImagePreview'
import { PendingUploadRow } from '../PendingUploadRow/PendingUploadRow'
import { PendingImageOperation } from '../PendingImageOperation/PendingImageOperation'
import { draftPath, PersistenceControls } from '../PersistenceControls/PersistenceControls'
import { UploadButton } from '../UploadButton/UploadButton'
import styles from './ResourceImage.module.scss'
import { api, ApiError, imageValidationError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import type { Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { record, text, type Json, type Resource } from '@/admin/resources'

interface ImageEditorOptions {
  source: Record<string, Json>
  resource: Resource
  id: string
  owner: string | null
  draftMode: boolean | undefined
  refresh?: () => void
  isLocked: () => boolean
  setLocked: (locked: boolean) => void
}

// Staged selections belong to the editor even while another section is visible.
export function useResourceImage({
  source,
  resource,
  id,
  owner,
  refresh,
  draftMode,
  isLocked,
  setLocked,
}: ImageEditorOptions) {
  const [imageEdit, setImageEdit] = useState<{
    error?: string
    file: File | null
    key: string
    expected: string
    removalApproved: boolean
  } | null>(null)
  const [imagePending, setImagePending] = useState(false)
  const imageError =
    imageEdit?.error ||
    (resource.image && imageEdit?.file && imageEdit.file.size > resource.imageMaxBytes
      ? messages[resource.imageLimitMessage]
      : undefined)
  const [imageFailure, setImageFailure] = useState('')
  const [imageConflict, setImageConflict] = useState<string>()
  const [imageRevision, setImageRevision] = useState(text(source.image_revision) || 'none')
  const [imageVersion, setImageVersion] = useState(Date.now)
  const [hasImage, setHasImage] = useState(Boolean(source.logo_url))
  const [failedImagePreview, setFailedImagePreview] = useState<number>()

  function acceptSnapshot(next: Record<string, Json>) {
    const nextRevision = text(next.image_revision) || 'none'
    if (nextRevision !== imageRevision) {
      setImageVersion((version) => version + 1)
    }
    setImageRevision(nextRevision)
    setHasImage(Boolean(next.logo_url))
  }

  const stageImage = useCallback(
    async (file: File | null) => {
      const removalApproved = !file && Boolean(draftMode)
      if (removalApproved && !(await confirmAdmin('image', messages.removeThisImage))) {
        return
      }
      setImageConflict(undefined)
      setImageFailure('')
      setImageEdit({ file, key: crypto.randomUUID(), expected: imageRevision, removalApproved })
    },
    [draftMode, imageRevision],
  )
  const saveImage = useCallback(
    async (explicit: boolean) => {
      if (!imageEdit || imagePending || isLocked()) {
        return false as const
      }
      const { file } = imageEdit
      if (imageError) {
        return
      }
      setLocked(true)
      try {
        if (
          imageConflict !== undefined &&
          (!explicit || !(await confirmAdmin('conflict', messages.persistence.imageConflict)))
        ) {
          return
        }
        if (
          !file &&
          !imageEdit.removalApproved &&
          imageConflict === undefined &&
          !(await confirmAdmin('image', messages.removeThisImage))
        ) {
          return
        }
        setImagePending(true)
        setImageFailure('')
        const query = new URLSearchParams({ expected: imageConflict ?? imageEdit.expected })
        if (resource.name === 'locations' && draftMode) {
          query.set('draft_only', 'true')
        }
        const result = record(
          await api(
            draftPath(`${resource.name}/${id}/${resource.image || ''}?${query.toString()}`, owner),
            file ? 'PUT' : 'DELETE',
            file ?? undefined,
          ),
        )
        setImageRevision(text(result.image_revision) || 'none')
        setHasImage(Boolean(file))
        setImageVersion((version) => version + 1)
        setImageEdit(null)
        setImageConflict(undefined)
        refresh?.()
      } catch (error) {
        const rejected = file && imageValidationError(error)
        if (rejected) {
          setImageEdit({ ...imageEdit, error: rejected })
          return
        }
        if (error instanceof ApiError && error.status === 412) {
          const conflict = error.issues.find((issue) => issue.path[0] === 'image')
          if (conflict) {
            setImageConflict(text(conflict.current) || 'none')
          }
          refresh?.()
        }
        setImageFailure(error instanceof Error ? error.message : messages.imageOperationFailed)
      } finally {
        setLocked(false)
        setImagePending(false)
      }
    },
    [
      isLocked,
      setLocked,
      imageEdit,
      imagePending,
      imageError,
      imageConflict,
      draftMode,
      resource,
      id,
      owner,
      refresh,
    ],
  )
  const clearImageEdit = useCallback(() => {
    setImageEdit(null)
    setImageFailure('')
    setImageConflict(undefined)
  }, [])

  return {
    resource,
    id,
    draftMode,
    hasImage,
    failedImagePreview,
    imageVersion,
    setFailedImagePreview,
    stageImage,
    saveImage,
    clearImageEdit,
    imageError,
    imageFailure,
    imageEdit,
    pending: imagePending,
    dirty: Boolean(imageEdit),
    acceptSnapshot,
  }
}

interface ResourceImageProps {
  image: ReturnType<typeof useResourceImage>
  entity?: Identity
  busy: boolean
  savingScope: string
}

export function ResourceImage({ image, entity, busy, savingScope }: ResourceImageProps) {
  const {
    resource,
    id,
    draftMode,
    hasImage,
    failedImagePreview,
    imageVersion,
    setFailedImagePreview,
    stageImage,
    saveImage,
    clearImageEdit,
    imageError,
    imageFailure,
    imageEdit,
    pending: imagePending,
  } = image

  return useMemo(() => {
    if (!resource.image) {
      return null
    }
    const preview = hasImage && failedImagePreview !== imageVersion && (
      <ImagePreview
        src={`/api/admin/backend/${resource.name}/${id}/${resource.image}?preview=${String(imageVersion)}`}
        alt={messages.imagePreview}
        fitPanel={false}
        width={1920}
        height={1080}
        onError={() => {
          setFailedImagePreview(imageVersion)
        }}
      />
    )
    const controls = (
      <Stack className={styles.imagePreview}>
        <EditorActionRow inline>
          <UploadButton
            label={hasImage ? messages.hikeEditor.replaceImage : messages.hikeEditor.uploadImage}
            inputLabel={messages.image}
            disabled={busy || Boolean(savingScope)}
            accept={resource.imageAccept}
            onFiles={([file]) => void stageImage(file)}
          />
          {hasImage && (
            <Button
              variant="outlined"
              color="primary"
              disabled={busy || Boolean(savingScope)}
              onClick={() => void stageImage(null)}
            >
              {messages.removeImage}
            </Button>
          )}
        </EditorActionRow>
        {imageEdit?.file && (
          <PendingUploadRow
            name={imageEdit.file.name}
            error={imageError}
            pending={imagePending}
            removeLabel={messages.cancel}
            onRemove={clearImageEdit}
          />
        )}
        {imageEdit && !imageEdit.file && (
          <PendingImageOperation
            label={messages.persistence.selectedRemoval}
            pending={imagePending}
            onCancel={clearImageEdit}
          />
        )}
      </Stack>
    )
    const persistence = (
      <PersistenceControls
        automatic={Boolean(draftMode && (imageEdit?.file !== null || imageEdit.removalApproved))}
        signature={imageEdit?.key ?? ''}
        pending={imagePending}
        blocked={busy || Boolean(savingScope)}
        operation={imageEdit?.file ? messages.persistence.uploading : messages.persistence.deleting}
        action={messages.persistence.saveImage}
        invalid={Boolean(imageError)}
        waiting={imageError}
        failure={imageError ? undefined : imageFailure}
        onSave={saveImage}
      />
    )

    return (
      <Stack>
        <Panel
          title={messages.editor.logo}
          entity={entity}
          formWidth="wide"
          dirty={Boolean(imageEdit)}
        >
          <Stack direction="row" className={styles.imageActions}>
            {preview}
            {controls}
          </Stack>
        </Panel>
        {persistence}
      </Stack>
    )
  }, [
    resource,
    hasImage,
    failedImagePreview,
    setFailedImagePreview,
    imageVersion,
    id,
    busy,
    savingScope,
    stageImage,
    imageEdit,
    imageError,
    imagePending,
    clearImageEdit,
    draftMode,
    imageFailure,
    saveImage,
    entity,
  ])
}
