import {
  Checkbox,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  Link,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material'

import { useId } from 'react'
import styles from './Applicability.module.scss'
import { adminHref } from '@/admin/routes'
import { tagTypes, type TagScope } from '@/admin/tags'
import messages from '@/admin/messages/en.json'

const labels = messages.tags

export function Applicability({
  scope,
  onChange,
  inherited,
  error,
}: {
  scope: TagScope
  onChange: (scope: TagScope) => void
  inherited?: { id: string; name: string | null }
  error?: string
}) {
  const errorId = useId()
  const scopeHint = scope == null ? labels.customize : labels.selectAtLeastOne

  return (
    <FormControl
      component="fieldset"
      error={Boolean(error)}
      data-field="applies_to"
      data-admin-compound-control
      aria-describedby={error ? errorId : undefined}
      aria-invalid={Boolean(error) || undefined}
    >
      <FormLabel component="legend">{labels.appliesTo}</FormLabel>
      <RadioGroup
        row
        value={scope == null ? 'all' : 'selected'}
        aria-label={labels.appliesTo}
        onChange={(_, value) => {
          onChange(value === 'all' ? null : [...tagTypes])
        }}
      >
        <FormControlLabel
          value="all"
          disabled={Boolean(inherited)}
          control={<Radio />}
          label={labels.allTypes}
        />
        <FormControlLabel
          value="selected"
          disabled={Boolean(inherited)}
          control={<Radio />}
          label={labels.selectedTypes}
        />
      </RadioGroup>
      <Stack className={styles.choices} direction="row">
        {tagTypes.map((type) => (
          <FormControlLabel
            key={type}
            label={labels.types[type]}
            control={
              <Checkbox
                disabled={Boolean(inherited) || scope == null}
                checked={scope == null || scope.includes(type)}
                onChange={(_, checked) => {
                  onChange(
                    tagTypes.filter((kind) => (kind === type ? checked : scope?.includes(kind))),
                  )
                }}
              />
            }
          />
        ))}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {inherited ? (
          <>
            {labels.inherited}{' '}
            <Link href={adminHref('tags', 'groups', inherited.id)}>
              {labels.editGroupNamed.replace('{name}', inherited.name ?? '')}
            </Link>
          </>
        ) : (
          scopeHint
        )}
      </Typography>
      {error && <FormHelperText id={errorId}>{error}</FormHelperText>}
    </FormControl>
  )
}
