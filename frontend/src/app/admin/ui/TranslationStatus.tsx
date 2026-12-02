'use client'

import { useEffect, useState } from 'react'
import { Chip, Stack } from '@mui/material'

import { AdminMessage } from './AdminMessage'

import { api, ApiError } from '@/admin/client'
import { readinessChipSx } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { record, type Json, type TranslationResource } from '@/admin/resources'

export function TranslationStatus({
  resource,
  id,
  locale,
  onAvailability,
  revision = 0,
}: {
  resource: TranslationResource
  id: string
  locale: string
  revision?: number
  onAvailability?: (locale: string, available: boolean) => void
}) {
  const [metadata, setMetadata] = useState<Record<string, Json>>()
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadStatus() {
      try {
        const result = record(await api(`${resource.name}/${id}?locale=${locale}`))
        if (active) {
          const translation = record(result.translation)
          setError('')
          setMetadata(translation)
          onAvailability?.(
            locale,
            translation.locale === locale && translation.review_status !== 'missing',
          )
        }
      } catch (error) {
        if (!active) {
          return
        }
        if (error instanceof ApiError && error.status === 404) {
          setMetadata({ review_status: 'missing' })
          onAvailability?.(locale, false)
        } else {
          setError(error instanceof Error ? error.message : messages.translationStatusUnavailable)
        }
      }
    }
    void loadStatus()
    return () => {
      active = false
    }
  }, [resource.name, id, locale, onAvailability, revision])

  if (error) {
    return <AdminMessage message={error} severity="error" />
  }
  if (!metadata) {
    return (
      <span role="status">
        {messages.persistence.loadingLocale.replace(
          '{language}',
          locale === 'sv' ? messages.swedish : messages.czech,
        )}
      </span>
    )
  }

  return <TranslationMetadata metadata={metadata} locale={locale} />
}

export function TranslationMetadata({
  metadata,
  locale,
}: {
  metadata: Record<string, Json>
  locale: string
}) {
  const missing = metadata.review_status === 'missing' || metadata.locale !== locale
  return (
    <TranslationBadges
      missing={missing}
      reviewStatus={metadata.review_status}
      outdated={Boolean(metadata.is_outdated)}
    />
  )
}

export function TranslationBadges({
  missing,
  reviewStatus,
  outdated,
}: {
  missing: boolean
  reviewStatus: Json | undefined
  outdated: boolean
}) {
  const review =
    typeof reviewStatus === 'string' && reviewStatus in messages.translationReviewLabels
      ? messages.translationReviewLabels[
          reviewStatus as keyof typeof messages.translationReviewLabels
        ]
      : messages.translationStatusUnknown

  return (
    <Stack
      direction="row"
      sx={{ flexWrap: 'wrap', gap: 1 }}
      aria-label={messages.translationStatus}
    >
      {missing ? (
        <Chip label={messages.translationMissing} sx={readinessChipSx('incomplete', false)} />
      ) : (
        <>
          <Chip
            label={review}
            sx={
              reviewStatus === 'manual' || reviewStatus === 'approved'
                ? readinessChipSx('ready', false)
                : undefined
            }
          />
          <Chip
            label={outdated ? messages.outdated : messages.current}
            sx={readinessChipSx(outdated ? 'incomplete' : 'ready')}
            variant="outlined"
          />
        </>
      )}
    </Stack>
  )
}
