import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Button, Chip, Stack, Typography } from '@mui/material'
import { IconTent } from '@tabler/icons-react'

import { AccommodationControl } from '../ui/AccommodationControl'
import { AccommodationOption } from '../ui/AccommodationOption'
import { AdminMessage } from '../ui/AdminMessage'
import { EditorActionRow } from '../ui/EditorActions'
import { Panel } from '../ui/EditorPanels'
import { useExplicitFieldErrors } from '../ui/SectionSave'
import { PersistenceControls } from '../ui/PersistenceControls'
import { ReadError } from '../ui/ReadError'
import { FieldGroup } from './FieldInformation'
import { NightTimes } from './OvernightOverview'
import { fill } from './fieldPresentation'
import { ApiError, api } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { fieldPath, type FieldNight, type FieldNightReview, type FieldPoi } from '@/admin/field'
import messages from '@/admin/messages/en.json'

const labels = messages.field

type Draft = {
  name: string
  accommodation_type: FieldNight['accommodation_type']
  revision: string
  snap?: FieldPoi
}

export function OvernightReview({
  headingBadge,
  night,
  timeZone,
  hikeId,
  now,
  remaining,
  unavailable,
  pending,
  onHold,
  onSave,
  onReject,
}: {
  headingBadge?: ReactNode
  night: FieldNight
  timeZone: string
  hikeId: string
  now: number
  remaining: number
  unavailable: boolean
  pending: boolean
  onHold: (hold: boolean) => void
  onSave: (body: FieldNightReview) => Promise<boolean>
  onReject: (revision: string) => Promise<boolean>
}) {
  const [results, setResults] = useState<FieldPoi[]>()
  const [lookupError, setLookupError] = useState('')
  const [retry, setRetry] = useState(0)
  const [draft, setDraft] = useState<Draft>()
  const [failure, setFailure] = useState('')
  const review = useRef<HTMLDivElement>(null)
  const validation = useExplicitFieldErrors(undefined, review)
  const path = `${fieldPath}/${hikeId}/nights/${night.id}`
  const hasOrigin = night.has_detection_location

  useEffect(() => {
    if (!hasOrigin || unavailable) {
      return
    }
    const controller = new AbortController()
    async function load() {
      try {
        const value = await api(
          path + '/pois',
          'GET',
          undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        )
        if (!controller.signal.aborted) {
          setResults(value as FieldPoi[])
          setLookupError('')
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLookupError(error instanceof Error ? error.message : labels.poiError)
        }
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [path, retry, hasOrigin, unavailable])

  const only = results?.length === 1 ? results[0] : undefined
  const suggested = only?.automatic ? only : undefined
  const automatic = results
    ? {
        name: suggested?.name ?? '',
        accommodation_type: suggested?.accommodation_type ?? ('tent' as const),
      }
    : undefined
  const value = draft ?? {
    revision: night.revision,
    ...(automatic ?? { name: night.name ?? '', accommodation_type: night.accommodation_type }),
  }
  const changed = Boolean(draft && draft.revision !== night.revision)
  const loading = hasOrigin && !results && !lookupError && !unavailable
  const action = night.confirmed ? labels.reviewNight : labels.confirmNight

  function update(patch: Partial<Draft>) {
    setDraft({ ...value, ...patch })
    onHold(true)
    setFailure('')
    validation.clear()
  }

  function discard() {
    setDraft(undefined)
    setFailure('')
    validation.clear()
    onHold(false)
  }

  async function save() {
    setFailure('')
    validation.clear()
    setDraft(value)
    onHold(true)
    try {
      if (
        await onSave({
          name: value.name || null,
          accommodation_type: value.accommodation_type,
          revision: value.revision,
          snap: value.snap
            ? { latitude: value.snap.latitude, longitude: value.snap.longitude }
            : null,
        })
      ) {
        discard()
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.issues.some((issue) => issue.path[0] === 'name') && validation.report(error)) {
          return
        }
        if (error.status === 422 && value.snap && error.issues.length === 0) {
          setDraft({ ...value, snap: undefined })
          setResults(undefined)
          setLookupError('')
          setRetry((current) => current + 1)
          setFailure(labels.snapUnavailable)
          return
        }
      }
      setFailure(error instanceof Error ? error.message : messages.garmin.saveFailed)
    }
  }

  async function reject() {
    if (!(await confirmAdmin('rejectNight', labels.rejectNightDetail))) {
      return
    }
    setFailure('')
    setDraft(value)
    onHold(true)
    try {
      if (await onReject(value.revision)) {
        discard()
      }
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.deleteFailed)
    }
  }

  function selectPoi(poi: FieldPoi) {
    if (!isSelected(poi)) {
      update({ snap: poi, name: poi.name ?? '', accommodation_type: poi.accommodation_type })
    }
  }

  function isSelected(poi: FieldPoi) {
    return value.snap?.latitude === poi.latitude && value.snap.longitude === poi.longitude
  }

  function pointDescription(poi: FieldPoi) {
    return (
      <Stack
        component="span"
        gap={0.25}
        minWidth={0}
        alignItems="flex-start"
        sx={{ overflowWrap: 'anywhere' }}
      >
        <AccommodationOption value={poi.accommodation_type} label={poi.name ?? undefined} />
        <Typography component="span" variant="caption" color="text.secondary">
          {fill(labels.distanceMetres, { distance: Math.round(poi.distance_metres) })}
        </Typography>
      </Stack>
    )
  }

  return (
    <Panel
      title={labels.overnights}
      headingBadge={headingBadge}
      entity="hike"
      icon={IconTent}
      dirty={draft ? true : undefined}
    >
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        <Typography variant="subtitle1" component="h3">
          {night.number === null
            ? labels.unnumberedNight
            : fill(labels.night, { number: night.number })}
        </Typography>
        <Chip
          label={night.confirmed ? labels.unreviewed : labels.unconfirmed}
          variant="outlined"
          color="warning"
          size="small"
        />
        {remaining > 0 && (
          <Typography variant="caption" color="text.secondary">
            {fill(labels.anotherNight, { count: remaining })}
          </Typography>
        )}
      </Stack>
      <NightTimes night={night} timeZone={timeZone} now={now} separated />
      <FieldGroup spaced>
        {unavailable || changed ? (
          <AdminMessage
            severity="warning"
            message={unavailable ? labels.unavailableReview : labels.changedReview}
          >
            <EditorActionRow inline>
              <Button onClick={discard} variant="outlined" color="inherit">
                {labels.discardReview}
              </Button>
              {!unavailable && (
                <Button
                  onClick={() => {
                    update({ revision: night.revision })
                  }}
                  variant="outlined"
                >
                  {labels.keepReview}
                </Button>
              )}
            </EditorActionRow>
          </AdminMessage>
        ) : null}
        {lookupError && (
          <ReadError
            message={lookupError}
            retry={() => {
              setLookupError('')
              setRetry((current) => current + 1)
            }}
          />
        )}
        {loading && (
          <Typography role="status" variant="body2" color="text.secondary">
            {labels.poiLoading}
          </Typography>
        )}
        {!hasOrigin && (
          <Typography variant="body2" color="text.secondary">
            {labels.noOrigin}
          </Typography>
        )}
        {results?.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {labels.noMatches}
          </Typography>
        )}
        {results && results.length > 0 && (
          <Stack
            component="section"
            aria-label={labels.nearby}
            spacing={0.75}
            sx={{
              p: 1,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              bgcolor: 'background.paper',
            }}
          >
            <Typography component="h4" variant="subtitle2" color="text.secondary">
              {labels.nearby}
            </Typography>
            <Stack component="ul" gap={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {results.map((poi) => (
                <Stack
                  component="li"
                  key={[poi.latitude, poi.longitude, poi.name, poi.accommodation_type].join(':')}
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  gap={1}
                  flexWrap="wrap"
                >
                  {pointDescription(poi)}
                  <Button
                    type="button"
                    variant="outlined"
                    aria-pressed={isSelected(poi)}
                    disabled={pending || unavailable || poi.location_status === 'water'}
                    onClick={() => {
                      selectPoi(poi)
                    }}
                  >
                    {isSelected(poi) ? labels.selected : labels.snap}
                  </Button>
                </Stack>
              ))}
            </Stack>
            {value.snap && (
              <Typography variant="body2" color="text.secondary">
                {labels.snapOnSave}
              </Typography>
            )}
          </Stack>
        )}
        <Box ref={review}>
          <AccommodationControl
            presentation="field"
            kind={value.accommodation_type}
            name={value.name}
            error={validation.issues.name}
            disabled={pending || unavailable}
            onKindChange={(kind) => {
              update({ accommodation_type: kind })
            }}
            onNameChange={(name) => {
              update({ name })
            }}
          />
        </Box>
      </FieldGroup>
      <FieldGroup>
        <PersistenceControls
          automatic={false}
          showMode={false}
          signature={draft ? JSON.stringify(value) : ''}
          persisted={Boolean(draft)}
          pending={pending}
          blocked={changed || unavailable || loading}
          failure={failure || undefined}
          invalid={validation.invalid}
          action={action}
          mobileAction={action}
          onSave={save}
          secondaryActions={
            <Button
              variant="outlined"
              color="error"
              disabled={pending || changed || unavailable}
              onClick={() => {
                void reject()
              }}
            >
              {messages.confirmActions.rejectNight.button}
            </Button>
          }
        />
      </FieldGroup>
    </Panel>
  )
}
