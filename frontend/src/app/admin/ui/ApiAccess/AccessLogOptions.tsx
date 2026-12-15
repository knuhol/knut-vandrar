import { useCallback, useState } from 'react'
import { TextField } from '@mui/material'
import {
  ListFilter,
  ListOptions,
  useListOptionsDialog,
} from '../EntityList/ListOptions/ListOptions'
import type { Credential } from './access'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
export const outcomes = {
  successful: copy.successful,
  failed: copy.failedOutcome,
  denied: copy.denied,
}
const defaults = { credential: '', outcome: '', from: '', to: '' }

export function useAccessLogOptions(credentials: Credential[], initial = '') {
  const [filters, setFilters] = useState({ ...defaults, credential: initial })
  const [page, setPage] = useState(1)
  const reset = useCallback(() => {
    setFilters(defaults)
    setPage(1)
  }, [])
  const dialog = useListOptionsDialog(reset)
  function change(values: Partial<typeof defaults>) {
    setFilters((current) => ({ ...current, ...values }))
    setPage(1)
  }
  const credentialOptions = credentials.map((row) => ({
    value: row.id,
    label: row.revoked_at ? row.name + messages.separator + copy.revoked : row.name,
  }))
  const outcomeOptions = Object.entries(outcomes).map(([value, label]) => ({ value, label }))
  const { credential, outcome, from, to } = filters
  const active = [
    credentialOptions.find((option) => option.value === credential)?.label,
    outcomeOptions.find((option) => option.value === outcome)?.label,
    from && copy.from + ' ' + from,
    to && copy.to + ' ' + to,
  ]
    .filter(Boolean)
    .join(messages.separator)
  const invalid = Boolean(from && to && from > to)

  return {
    ...dialog,
    filters,
    credentialOptions,
    outcomeOptions,
    active,
    reset,
    change,
    invalid,
    page,
    setPage,
  }
}

export type LogOptions = ReturnType<typeof useAccessLogOptions>

export function AccessLogOptions({ options }: { options: LogOptions }) {
  const { filters, change, invalid } = options
  return (
    <ListOptions options={options} invalid={invalid}>
      <ListFilter
        label={copy.credential}
        value={filters.credential}
        onChange={(credential) => {
          change({ credential })
        }}
        options={[{ value: '', label: copy.allCredentials }, ...options.credentialOptions]}
      />
      <ListFilter
        label={copy.outcome}
        value={filters.outcome}
        onChange={(outcome) => {
          change({ outcome })
        }}
        options={[{ value: '', label: copy.allOutcomes }, ...options.outcomeOptions]}
      />
      <TextField
        type="date"
        label={copy.from}
        value={filters.from}
        onChange={(event) => {
          change({ from: event.target.value })
        }}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      <TextField
        type="date"
        label={copy.to}
        value={filters.to}
        onChange={(event) => {
          change({ to: event.target.value })
        }}
        error={invalid}
        helperText={invalid && copy.filterError}
        slotProps={{ inputLabel: { shrink: true } }}
      />
    </ListOptions>
  )
}
