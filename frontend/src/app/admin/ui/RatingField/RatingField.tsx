import { useId } from 'react'
import { Button, FormControl, FormLabel, Rating, Stack, Typography } from '@mui/material'

import { EditorActionRow } from '../EditorActions/EditorActions'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './RatingField.module.scss'
import messages from '@/admin/messages/en.json'

const labels = messages.adminRating
const NOT_APPLICABLE = -1
const unrated = null
const choices = [
  { value: 0, label: labels.zeroStars },
  {
    value: NOT_APPLICABLE,
    label: labels.notApplicable,
    accessibleLabel: labels.notApplicableLabel,
  },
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

  let state
  if (starValue !== null) {
    state = labels.score.replace('{value}', String(starValue))
  } else if (value === NOT_APPLICABLE) {
    state = labels.notApplicable
  } else {
    state = labels.unrated
  }

  let emptyLabel
  if (value === 0) {
    emptyLabel = labels.zeroStars
  } else if (value === NOT_APPLICABLE) {
    emptyLabel = labels.notApplicableLabel
  } else {
    emptyLabel = labels.unrated
  }

  return (
    <FormControl data-editor-control data-editor-rating error={error} className={styles.field}>
      <FormLabel data-editor-label id={id + '-label'}>
        {label}
      </FormLabel>
      <Stack
        data-editor-input
        role="group"
        aria-labelledby={id + '-label'}
        aria-describedby={help ? id + '-help' : undefined}
        className={styles.content}
      >
        <Stack direction="row" className={styles.controls}>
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
            className={styles.rating}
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
              className={styles.clear}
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
