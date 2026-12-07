import { createContext, useContext, useId, useState } from 'react'
import { Alert, Box, Button, IconButton, Popover, Stack, Tooltip, Typography } from '@mui/material'
import { Slash, WandSparkles } from 'lucide-react'
import { adminFieldLabel, record, text, type Json } from '@/admin/resources'
import { canPopulateHikeField } from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'

type Section = Parameters<typeof canPopulateHikeField>[0]
export type WandAction = { enabled: boolean } | { source: string }
export const HikeAutomation = createContext<{
  groups: Record<string, Json>
  blocked?: boolean
  onAction: (group: string, action: WandAction) => void | Promise<void>
} | null>(null)

const labels = messages.wand

function name(source: string) {
  const sources: Partial<Record<string, string>> = labels.sources
  return sources[source] ?? source
}

function format(values: Json): string {
  return Array.isArray(values)
    ? values
        .map((value) => format(value))
        .filter(Boolean)
        .join(' · ')
    : text(values)
}

export function HikeAutomationIndicator({
  section,
  field,
  fieldLabel,
  readOnlyReason,
}: {
  section: Section
  field: string
  fieldLabel?: string
  readOnlyReason?: string
}) {
  const state = useContext(HikeAutomation)
  const id = useId()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const alias: Record<string, string> = {
    accommodation: 'accommodation_type',
    firstDate: 'overnight_dates',
    nights: 'overnight_dates',
  }
  const group = Object.entries(state?.groups ?? {}).find(([, candidate]) => {
    const fields = record(candidate).fields
    return Array.isArray(fields) && fields.includes(alias[field] ?? field)
  })
  if (!group || !canPopulateHikeField(section, field) || !state) {
    return null
  }
  const [groupId, raw] = group
  const wand = record(raw)
  const enabled = wand.enabled !== false
  const source = text(wand.source)
  const backed = enabled && Boolean(source)
  const alternatives = record(wand.alternatives)
  const potential = Array.isArray(wand.potential_sources) ? wand.potential_sources : []
  const fields = Array.isArray(wand.fields) ? wand.fields : []
  const disabled = busy || state.blocked
  const caption = [fieldLabel, labels.title].filter(Boolean).join(' · ')

  async function apply(action: WandAction) {
    setBusy(true)
    setError('')
    try {
      await state?.onAction(groupId, action)
      setAnchor(null)
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : messages.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Tooltip title={caption}>
        <IconButton
          size="small"
          aria-label={caption}
          aria-expanded={Boolean(anchor)}
          aria-controls={anchor ? id : undefined}
          aria-haspopup="dialog"
          data-automation-backed={backed ? 'true' : undefined}
          color={backed ? 'primary' : 'inherit'}
          onClick={(event) => {
            setError('')
            setAnchor(event.currentTarget)
          }}
        >
          <Box sx={{ position: 'relative', display: 'flex' }}>
            <WandSparkles size={14} aria-hidden />
            {!enabled && <Slash size={14} aria-hidden style={{ position: 'absolute' }} />}
          </Box>
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => {
          setAnchor(null)
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Stack
          id={id}
          role="dialog"
          aria-label={caption}
          gap={1}
          sx={{ p: 2, maxWidth: 'min(28rem, 95vw)' }}
        >
          <Typography variant="subtitle1">{caption}</Typography>
          <Typography variant="body2">
            {labels.group.replace(
              '{fields}',
              fields.map((item) => adminFieldLabel(text(item))).join(', '),
            )}
          </Typography>
          <Typography variant="body2">
            {labels.current} · {source ? name(source) : labels.retained}
          </Typography>
          <Typography variant="body2">
            {labels.potential} · {potential.map((item) => name(text(item))).join(' → ')}
          </Typography>
          {Object.entries(alternatives).map(([candidate, value]) => (
            <Button
              key={candidate}
              size="small"
              disabled={disabled || Boolean(readOnlyReason)}
              onClick={() => void apply({ source: candidate })}
            >
              {name(candidate)} · {labels.useValue.replace('{value}', format(value))}
            </Button>
          ))}
          <Button
            size="small"
            disabled={disabled}
            onClick={() => void apply({ enabled: !enabled })}
          >
            {enabled ? labels.disable : labels.enable}
          </Button>
          {state.blocked && <Typography variant="body2">{labels.saveFirst}</Typography>}
          {readOnlyReason && <Typography variant="body2">{readOnlyReason}</Typography>}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Popover>
    </>
  )
}
