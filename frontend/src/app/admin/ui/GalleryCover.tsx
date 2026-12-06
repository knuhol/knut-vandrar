import { Button, Chip } from '@mui/material'

import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'

export type CoverState = 'saved' | 'pending'

export function CoverBadge({ state, overlay = false }: { state: CoverState; overlay?: boolean }) {
  const pending = state === 'pending'
  const color = pending ? adminColor('persistence', 'unsaved') : adminColor('presentation', 'cover')
  return (
    <Chip
      label={messages.galleryCover[state]}
      variant={pending ? 'filled' : 'outlined'}
      sx={{
        color: pending && overlay ? 'common.black' : color,
        borderColor: adminColor('presentation', 'coverOutline'),
        bgcolor: overlay ? (pending ? color : 'background.default') : 'transparent',
        ...(overlay && {
          position: 'absolute',
          top: 4,
          right: 4,
          '& .MuiChip-label': { px: 0.75 },
        }),
      }}
    />
  )
}

export function CoverAction({
  active,
  disabled,
  onClick,
}: {
  active: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="outlined"
      disabled={disabled}
      onClick={onClick}
      sx={{
        '--variant-outlinedColor': adminColor('presentation', 'cover'),
        '--variant-outlinedBorder': adminColor('presentation', 'coverOutline'),
        '&:hover': { '--variant-outlinedBg': adminColor('presentation', 'coverTint') },
      }}
    >
      {active ? messages.galleryCover.remove : messages.galleryCover.set}
    </Button>
  )
}
