import { useLayoutEffect, useState } from 'react'
import {
  Alert,
  Box,
  ButtonBase,
  FormControlLabel,
  Popover,
  Stack,
  Switch,
  Typography,
} from '@mui/material'
import {
  IconCheck,
  IconCurrentLocation,
  IconDatabase,
  IconFile,
  IconFlag,
  IconMapPin,
  IconSatellite,
  IconTent,
  IconWand,
  IconWandOff,
} from '@tabler/icons-react'
import { fieldIndicatorGap } from './adminFormLayout'
import { FieldHelp } from './FieldHelp'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { entityIcons } from '@/admin/entities'
import { automationAppearance, type WandAction } from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'
import { adminFieldLabel, record, text, type Json } from '@/admin/resources'

const labels = messages.wand

const sourceIcons = {
  recorded: [entityIcons.trail, adminColor('provenance', 'recorded')],
  planned: [entityIcons.trackCollection, adminColor('provenance', 'planning')],
  live: [IconSatellite, adminColor('provenance', 'mapshare')],
  mapshare: [IconFile, adminColor('provenance', 'mapshare')],
  reverse_geocoding: [IconMapPin, adminColor('entity', 'hikingArea')],
  first_pending: [IconFlag, adminColor('entity', 'trackCollection')],
  coordinate_match: [IconCurrentLocation, adminColor('entity', 'trail')],
  osm: [IconMapPin, adminColor('entity', 'hikingArea')],
  tent: [IconTent, adminColor('entity', 'hikingArea')],
} as const

function sourceName(source: string) {
  const sources: Readonly<Partial<Record<string, string>>> = labels.sources
  return sources[source] ?? source
}

function format(
  value: Json,
  timeZone?: string,
  resolveLabel?: (id: string) => string | undefined,
): string {
  if (Array.isArray(value)) {
    return value
      .map((member) => format(member, timeZone, resolveLabel))
      .filter(Boolean)
      .join(' · ')
  }
  const short = text(value)
  if (timeZone && /^\d{4}-\d{2}-\d{2}T/.test(short) && Number.isFinite(Date.parse(short))) {
    return adminDateTimeFormatter({ timeZone }).format(Date.parse(short))
  }
  return resolveLabel?.(short) ?? short
}

const nightCollectionFields = new Set(['stays', 'overnight_dates'])

function sourceSummary(
  value: Json,
  fields: string[],
  timeZone?: string,
  resolveLabel?: (id: string) => string | undefined,
) {
  const nights = Array.isArray(value) && value.length === 1 ? value[0] : undefined
  if (fields.length === 1 && nightCollectionFields.has(fields[0]) && Array.isArray(nights)) {
    const count = new Set(nights).size
    return count === 1 ? labels.oneNight : labels.nights.replace('{count}', String(count))
  }
  return format(value, timeZone, resolveLabel)
}

const sourceRow = {
  display: 'grid',
  boxSizing: 'border-box',
  gridTemplateColumns: '1.05rem 1rem minmax(0, 1fr) clamp(4.5rem, 24%, 5.125rem) 1rem',
  gap: 0.75,
  alignItems: 'center',
  minHeight: 'var(--admin-touch-target)',
  width: '100%',
  px: 1,
  py: 0.5,
  borderRadius: 1,
  textAlign: 'start',
} as const

const viewportMargin = 16

function useWandPosition(trigger: HTMLElement | null) {
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{
    anchor: HTMLElement
    top: number
    left: number
    height: number
    above: boolean
  }>()

  useLayoutEffect(() => {
    if (!trigger) {
      return
    }
    const currentTrigger = trigger
    const field = trigger.closest('[data-editor-field-row], [data-comparison-cell]')
    const anchor =
      field?.querySelector(
        '[data-editor-input], .MuiInputBase-root, [data-comparison-read-only]',
      ) ??
      field?.querySelector('[data-comparison-value]') ??
      trigger.closest('[data-editor-panel-heading]') ??
      trigger

    if (!content) {
      const bounds = anchor.getBoundingClientRect()
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
        anchor.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      }
    }

    function measure() {
      const bounds = anchor.getBoundingClientRect()
      const upperEdge = Math.floor(bounds.top) - fieldIndicatorGap
      const lowerEdge = Math.ceil(bounds.bottom) + fieldIndicatorGap
      const below = window.innerHeight - viewportMargin - lowerEdge
      const above = upperEdge - viewportMargin
      const placeAbove = below < (content?.offsetHeight ?? 0) && above > below
      const next = {
        anchor: currentTrigger,
        top: placeAbove ? upperEdge : lowerEdge,
        left: Math.round(bounds.left),
        height: Math.max(0, placeAbove ? above : below),
        above: placeAbove,
      }
      setPosition((previous) =>
        previous?.anchor === next.anchor &&
        previous.top === next.top &&
        previous.left === next.left &&
        previous.height === next.height &&
        previous.above === next.above
          ? previous
          : next,
      )
    }

    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(anchor)
    if (content) {
      observer?.observe(content)
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [trigger, content])

  return { position: position?.anchor === trigger ? position : undefined, setContent }
}

export function WandSourcePopover({
  id,
  caption,
  anchor,
  group,
  blocked,
  pending,
  error,
  readOnlyReason,
  timeZone,
  resolveLabel,
  close,
  apply,
}: {
  id: string
  caption: string
  anchor: HTMLElement | null
  group: Json
  blocked?: boolean
  pending: boolean
  error: string
  readOnlyReason?: string
  timeZone?: string
  resolveLabel?: (id: string) => string | undefined
  close: () => void
  apply: (action: WandAction) => void
}) {
  const { position, setContent } = useWandPosition(anchor)
  const raw = record(group)
  const { enabled, source, backed } = automationAppearance(group)
  const WandIcon = enabled ? IconWand : IconWandOff
  const priority = Array.isArray(raw.potential_sources)
    ? raw.potential_sources.map((source) => text(source))
    : []
  const alternatives = record(raw.alternatives)
  const fields = Array.isArray(raw.fields) ? raw.fields.map((field) => text(field)) : []
  const disabled = pending || blocked
  const canApplyAlternative =
    !blocked &&
    !readOnlyReason &&
    priority.some(
      (candidate) => Object.hasOwn(alternatives, candidate) && !(backed && source === candidate),
    )
  return (
    <Popover
      open={Boolean(anchor && position)}
      anchorReference="anchorPosition"
      anchorPosition={position}
      transformOrigin={{ vertical: position?.above ? 'bottom' : 'top', horizontal: 'left' }}
      marginThreshold={viewportMargin}
      onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: {
          id,
          role: 'dialog',
          'aria-label': caption,
          'aria-busy': pending || undefined,
          sx: {
            width: 374,
            maxWidth: 'calc(100vw - 32px)',
            maxHeight: position?.height,
            minHeight: 0,
          },
        },
      }}
    >
      <Stack ref={setContent} gap={0.5} sx={{ p: 1.5 }}>
        <Stack direction="row" gap={1} alignItems="center" justifyContent="space-between">
          <Typography variant="subtitle1">{labels.potential}</Typography>
          <Stack
            direction="row"
            alignItems="center"
            gap={0.75}
            sx={{ color: enabled ? 'primary.main' : 'text.secondary' }}
          >
            <WandIcon size={14} aria-hidden />
            <FormControlLabel
              label={labels.switch}
              labelPlacement="start"
              sx={{ m: 0, gap: 0.5, color: 'text.primary' }}
              control={
                <Switch
                  size="small"
                  checked={enabled}
                  disabled={disabled}
                  slotProps={{
                    input: {
                      role: 'switch',
                      'aria-label': labels.switch,
                      title: enabled ? labels.disable : labels.enable,
                    },
                  }}
                  onChange={(_, checked) => {
                    apply({ enabled: checked })
                  }}
                />
              }
            />
          </Stack>
        </Stack>
        {fields.length > 1 && (
          <FieldHelp>
            {labels.group.replace(
              '{fields}',
              fields.map((field) => adminFieldLabel(field)).join(', '),
            )}
          </FieldHelp>
        )}
        <Box component="ol" aria-label={labels.potential} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {priority.map((candidate, index) => {
            const inUse = backed && source === candidate
            const available = Object.hasOwn(alternatives, candidate)
            const value =
              sourceSummary(alternatives[candidate], fields, timeZone, resolveLabel) ||
              messages.notSpecified
            const [SourceIcon, color] = Object.hasOwn(sourceIcons, candidate)
              ? sourceIcons[candidate as keyof typeof sourceIcons]
              : [IconDatabase, 'currentColor']
            const cells = (
              <>
                <Typography variant="caption" color="text.secondary">
                  {index + 1}.
                </Typography>
                <SourceIcon size={16} color={color} aria-hidden />
                <Typography
                  variant="body2"
                  color={!available && !inUse ? 'text.secondary' : undefined}
                >
                  {sourceName(candidate)}
                </Typography>
                <Typography
                  variant="body2"
                  data-wand-source-value
                  sx={{
                    textAlign: 'end',
                    overflowWrap: 'anywhere',
                    color: inUse ? 'primary.main' : available ? 'text.primary' : 'text.disabled',
                  }}
                >
                  {inUse ? labels.inUse : available ? value : labels.unavailable}
                </Typography>
                {inUse ? (
                  <IconCheck size={16} color="var(--mui-palette-primary-main)" aria-hidden />
                ) : available ? (
                  <IconWandOff size={16} aria-hidden />
                ) : (
                  <span aria-hidden />
                )}
              </>
            )
            return (
              <li key={candidate} aria-current={inUse || undefined}>
                {available && !inUse ? (
                  <ButtonBase
                    aria-label={
                      sourceName(candidate) + ' · ' + labels.useValue.replace('{value}', value)
                    }
                    title={labels.applyManual}
                    disabled={disabled || Boolean(readOnlyReason)}
                    onClick={() => {
                      apply({ source: candidate })
                    }}
                    sx={{ ...sourceRow, '&:hover': { bgcolor: 'action.hover' } }}
                  >
                    {cells}
                  </ButtonBase>
                ) : (
                  <Box sx={{ ...sourceRow, bgcolor: inUse ? 'action.selected' : undefined }}>
                    {cells}
                  </Box>
                )}
              </li>
            )
          })}
        </Box>
        {!backed && <FieldHelp>{enabled ? labels.retained : labels.protectedValue}</FieldHelp>}
        {canApplyAlternative && (
          <Stack direction="row" gap={0.75} alignItems="center" color="text.secondary">
            <IconWandOff size={14} aria-hidden />
            <FieldHelp>{labels.consequence}</FieldHelp>
          </Stack>
        )}
        {blocked && <FieldHelp>{labels.saveFirst}</FieldHelp>}
        {readOnlyReason && <FieldHelp>{readOnlyReason}</FieldHelp>}
        {error && <Alert severity="error">{error}</Alert>}
      </Stack>
    </Popover>
  )
}
