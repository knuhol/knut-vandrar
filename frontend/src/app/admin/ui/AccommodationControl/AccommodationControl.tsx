import {
  FormControl,
  FormHelperText,
  FormLabel,
  InputAdornment,
  MenuItem,
  OutlinedInput,
  Select,
} from '@mui/material'
import { useId } from 'react'
import { AccommodationOption } from '../AccommodationOption/AccommodationOption'
import styles from './AccommodationControl.module.scss'

import type { OvernightStay } from '@/api/tracking'
import messages from '@/admin/messages/en.json'

type Kind = OvernightStay['accommodation_type']
const kinds = Object.keys(messages.overnightTypes) as Kind[]

export function AccommodationControl({
  kind,
  name,
  disabled,
  error,
  presentation,
  onKindChange,
  onNameChange,
}: {
  kind: Kind
  name: string
  disabled?: boolean
  error?: string
  presentation?: 'field'
  onKindChange: (kind: Kind) => void
  onNameChange: (name: string) => void
}) {
  const id = useId()
  return (
    <FormControl
      variant="outlined"
      error={Boolean(error)}
      disabled={disabled}
      fullWidth
      data-field="name"
    >
      <FormLabel htmlFor={id} className={styles.label}>
        {messages.field.name}
      </FormLabel>
      <OutlinedInput
        id={id}
        name="name"
        value={name}
        onChange={(event) => {
          onNameChange(event.target.value)
        }}
        inputProps={{ maxLength: 300, 'aria-describedby': error ? id + '-error' : undefined }}
        className={styles.input}
        data-field={presentation === 'field' || undefined}
        startAdornment={
          <InputAdornment position="start" className={styles.adornment}>
            <Select
              variant="standard"
              disableUnderline
              disabled={disabled}
              value={kind}
              onChange={(event) => {
                onKindChange(event.target.value)
              }}
              inputProps={{ 'aria-label': messages.field.kind }}
              SelectDisplayProps={{ 'aria-required': true }}
              renderValue={(value) => <AccommodationOption value={value} iconOnly />}
              className={styles.typeSelect}
            >
              {kinds.map((value) => (
                <MenuItem key={value} value={value} className={styles.option}>
                  <AccommodationOption value={value} />
                </MenuItem>
              ))}
            </Select>
          </InputAdornment>
        }
      />
      {error && <FormHelperText id={id + '-error'}>{error}</FormHelperText>}
    </FormControl>
  )
}
