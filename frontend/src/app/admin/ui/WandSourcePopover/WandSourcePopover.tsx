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
import { FIELD_INDICATOR_GAP } from '../adminFormLayout'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './WandSourcePopover.module.scss'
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

const VIEWPORT_MARGIN = 16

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
      const upperEdge = Math.floor(bounds.top) - FIELD_INDICATOR_GAP
      const lowerEdge = Math.ceil(bounds.bottom) + FIELD_INDICATOR_GAP
      const below = window.innerHeight - VIEWPORT_MARGIN - lowerEdge
      const above = upperEdge - VIEWPORT_MARGIN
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
      marginThreshold={VIEWPORT_MARGIN}
      onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: {
          id,
          role: 'dialog',
          'aria-label': caption,
          'aria-busy': pending || undefined,
          className: styles.paper,
          style: {
            '--admin-popover-height': position ? String(position.height) + 'px' : undefined,
          },
        },
      }}
    >
      <Stack ref={setContent} className={styles.panel}>
        <Stack direction="row" className={styles.heading}>
          <Typography variant="subtitle1">{labels.potential}</Typography>
          <Stack direction="row" className={styles.status} data-enabled={enabled || undefined}>
            <WandIcon size={14} aria-hidden />
            <FormControlLabel
              label={labels.switch}
              labelPlacement="start"
              className={styles.selected}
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
        <Box component="ol" aria-label={labels.potential} className={styles.sources}>
          {priority.map((candidate, index) => {
            const inUse = backed && source === candidate
            const available = Object.hasOwn(alternatives, candidate)
            const value =
              sourceSummary(alternatives[candidate], fields, timeZone, resolveLabel) ||
              messages.notSpecified
            const [SourceIcon, color] = Object.hasOwn(sourceIcons, candidate)
              ? sourceIcons[candidate as keyof typeof sourceIcons]
              : [IconDatabase, 'currentColor']

            let sourceColor
            if (inUse) {
              sourceColor = 'var(--mui-palette-primary-main)'
            } else if (available) {
              sourceColor = 'var(--mui-palette-text-primary)'
            } else {
              sourceColor = 'var(--mui-palette-text-disabled)'
            }

            let sourceLabel
            if (inUse) {
              sourceLabel = labels.inUse
            } else if (available) {
              sourceLabel = value
            } else {
              sourceLabel = labels.unavailable
            }

            const cells = (
              <>
                <Typography variant="caption" color="textSecondary">
                  {index + 1}.
                </Typography>
                <SourceIcon size={16} color={color} aria-hidden />
                <Typography
                  variant="body2"
                  color={!available && !inUse ? 'textSecondary' : undefined}
                >
                  {sourceName(candidate)}
                </Typography>
                <Typography
                  variant="body2"
                  data-wand-source-value
                  className={styles.value}
                  style={{
                    '--admin-source-color': sourceColor,
                  }}
                >
                  {sourceLabel}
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
                    className={styles.selectSource}
                  >
                    {cells}
                  </ButtonBase>
                ) : (
                  <Box className={styles.source} data-in-use={inUse || undefined}>
                    {cells}
                  </Box>
                )}
              </li>
            )
          })}
        </Box>
        {!backed && <FieldHelp>{enabled ? labels.retained : labels.protectedValue}</FieldHelp>}
        {canApplyAlternative && (
          <Stack direction="row" sx={{ color: 'text.secondary' }} className={styles.unavailable}>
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
