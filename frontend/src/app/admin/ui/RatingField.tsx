import { useId } from 'react'
import { Button, FormControl, FormLabel, Rating, Stack, Typography } from '@mui/material'

import { EditorActionRow } from './EditorActions'
import { FieldHelp } from './FieldHelp'
import messages from '@/admin/messages/en.json'

const labels = messages.adminRating
const notApplicable = -1
const unrated = null
const choices = [
  { value: 0, label: labels.zeroStars },
  { value: notApplicable, label: labels.notApplicable, accessibleLabel: labels.notApplicableLabel },
  { value: unrated, label: labels.unrated },
]

function starLabel(stars: number) {
  return stars === 1 ? labels.oneStar : labels.stars.replace('{value}', String(stars))
}

export function RatingField({
  label,
  value,
  error,
  help,
  onChange,
}: {
  label: string
  value: number | null
  error?: boolean
  help?: string
  onChange: (value: number | null) => void
}) {
  const id = useId()
  const starValue = value !== null && value >= 0 ? value / 2 : null
  const state =
    starValue !== null
      ? labels.score.replace('{value}', String(starValue))
      : value === notApplicable
        ? labels.notApplicable
        : labels.unrated
  const emptyLabel =
    value === 0
      ? labels.zeroStars
      : value === notApplicable
        ? labels.notApplicableLabel
        : labels.unrated

  return (
    <FormControl data-editor-control data-editor-rating error={error} sx={{ rowGap: 0.5 }}>
      <FormLabel data-editor-label id={id + '-label'}>
        {label}
      </FormLabel>
      <Stack
        data-editor-input
        role="group"
        aria-labelledby={id + '-label'}
        aria-describedby={help ? id + '-help' : undefined}
        gap={0.5}
      >
        <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
          <Rating
            role="radiogroup"
            aria-labelledby={id + '-label'}
            name={id}
            value={starValue || null}
            precision={0.5}
            emptyLabelText={emptyLabel}
            getLabelText={starLabel}
            onChange={(_, next) => {
              onChange(next === null ? null : next * 2)
            }}
            sx={{
              color: 'primary.main',
              fontSize: '2.25rem',
              '& .MuiRating-decimal': {
                display: 'flex',
                alignItems: 'center',
                minHeight: 'var(--admin-touch-target)',
              },
              '& .MuiRating-decimal > label': {
                display: 'flex',
                alignItems: 'center',
                height: '100%',
              },
              // MUI's half label normally only has width while that half is visible.
              // Keep its native radio hit area available even without a hover preview.
              '& .MuiRating-decimal > label:first-of-type': {
                width: '50% !important',
                insetInlineStart: 0,
                insetBlockStart: 0,
                zIndex: 1,
              },
              '&.Mui-focusVisible .MuiRating-iconActive': {
                outlineColor: 'var(--admin-focus-color)',
              },
            }}
          />
          <Typography component="output" variant="body2" color="text.secondary">
            {state}
          </Typography>
        </Stack>
        <EditorActionRow inline>
          {choices.map((choice) => (
            <Button
              key={choice.label}
              size="small"
              aria-label={choice.accessibleLabel}
              aria-pressed={value === choice.value}
              sx={{ '&[aria-pressed="true"]': { bgcolor: 'action.selected' } }}
              onClick={() => {
                onChange(choice.value)
              }}
            >
              {choice.label}
            </Button>
          ))}
        </EditorActionRow>
      </Stack>
      {help && <FieldHelp id={id + '-help'}>{help}</FieldHelp>}
    </FormControl>
  )
}
