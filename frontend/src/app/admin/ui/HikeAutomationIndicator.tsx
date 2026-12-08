import { createContext, useContext, useId, useState } from 'react'
import { IconButton, Tooltip } from '@mui/material'
import { IconWandOff, IconWand } from '@tabler/icons-react'
import { fieldIndicatorSize, pixels } from './adminFormLayout'
import { WandSourcePopover } from './WandSourcePopover'
import type { Json } from '@/admin/resources'
import {
  automationAppearance,
  automationForField,
  canPopulateHikeField,
  type WandAction,
} from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'

type Section = Parameters<typeof canPopulateHikeField>[0]
export const HikeAutomation = createContext<{
  groups: Record<string, Json>
  blocked?: boolean
  dirtyFields?: ReadonlySet<string>
  timeZone?: string
  onAction: (group: string, action: WandAction) => void | Promise<void>
} | null>(null)

const labels = messages.wand

export function HikeAutomationIndicator({
  section,
  field,
  fieldLabel,
  readOnlyReason,
  resolveLabel,
}: {
  section: Section
  field: string
  fieldLabel?: string
  readOnlyReason?: string
  resolveLabel?: (id: string) => string | undefined
}) {
  const state = useContext(HikeAutomation)
  const id = useId()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const group = automationForField(state?.groups ?? {}, field)
  if (!group || !canPopulateHikeField(section, field) || !state) {
    return null
  }
  const [groupId, raw] = group
  const { enabled, backed } = automationAppearance(raw)
  const WandIcon = enabled ? IconWand : IconWandOff
  const caption = [fieldLabel, labels.title].filter(Boolean).join(' · ')

  async function apply(action: WandAction) {
    if (busy || state?.blocked) {
      return
    }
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
          color={enabled ? 'primary' : 'inherit'}
          sx={{
            width: pixels(fieldIndicatorSize),
            height: pixels(fieldIndicatorSize),
            ...(enabled ? {} : { color: 'text.secondary' }),
          }}
          onClick={(event) => {
            setError('')
            setAnchor(event.currentTarget)
          }}
        >
          <WandIcon size={14} aria-hidden />
        </IconButton>
      </Tooltip>
      <WandSourcePopover
        id={id}
        caption={caption}
        anchor={anchor}
        group={raw}
        pending={busy}
        blocked={state.blocked}
        error={error}
        readOnlyReason={readOnlyReason}
        timeZone={state.timeZone}
        resolveLabel={resolveLabel}
        close={() => {
          setAnchor(null)
        }}
        apply={(action) => {
          void apply(action)
        }}
      />
    </>
  )
}
