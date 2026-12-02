'use client'

import { useEffect, useState } from 'react'
import { Box, Autocomplete, Button, Stack, TextField } from '@mui/material'
import { EntityIcon } from './EntityList/DirectoryParts'
import { AdminMessage } from './AdminMessage'
import { resourceIdentity, type Identity } from '@/admin/entities'
import { adminColor, fieldLabelColorSx } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

import { api } from '@/admin/client'
import { record, text, title, type Json } from '@/admin/resources'

function referenceName(item: Json, label?: (value: Json) => string) {
  const name = label ? label(item) : title(item)
  return name && name !== record(item).id ? name : messages.entityList.untitled
}

export function ReferenceField({
  resource,
  filters,
  disabled = false,
  helperText,
  error: invalid,
  optionLabel,
  resolveSelected = false,
  compact = false,
  selectedName,
  value,
  onChange,
  required,
  mandatory = required,
  label,
}: {
  resource: string
  compact?: boolean
  filters?: Record<string, string>
  disabled?: boolean
  error?: boolean
  helperText?: string
  optionLabel?: (value: Json) => string
  selectedName?: string
  resolveSelected?: boolean
  value: Json
  onChange: (value: Json, label?: string) => void
  mandatory?: boolean
  required: boolean
  label: string
}) {
  const [options, setOptions] = useState<{ id: string; label: string; entity?: Identity }[]>([])
  const [resolvedOption, setResolvedOption] = useState<{
    id: string
    label: string
    entity?: Identity
  }>()
  const [total, setTotal] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function load() {
    setBusy(true)
    setError('')
    try {
      const page = record(
        await api(
          `${resource}?${new URLSearchParams({ ...filters, locale: 'en', limit: '20', offset: text(options.length) }).toString()}`,
        ),
      )
      const entries = Array.isArray(page.items) ? page.items : []
      setOptions((previous) => [
        ...previous,
        ...entries.map((item) => ({
          id: text(record(item).id),
          entity: resourceIdentity(resource, record(item).kind),
          label: referenceName(item, optionLabel),
        })),
      ])
      setTotal(typeof page.total === 'number' ? page.total : 0)
    } catch (error) {
      setError(error instanceof Error ? error.message : messages.unableToLoadOptions)
    } finally {
      setBusy(false)
    }
  }
  const selectedFromPage = options.find((option) => option.id === value)
  const selectedId = typeof value === 'string' ? value : null
  useEffect(() => {
    if (!resolveSelected || selectedName || !selectedId || selectedFromPage) {
      return
    }
    let active = true
    async function loadSelected(id: string) {
      try {
        const item = await api(`${resource}/${encodeURIComponent(id)}?locale=en`)
        const name = referenceName(item, optionLabel)
        if (active && name) {
          setResolvedOption({
            id,
            label: name,
            entity: resourceIdentity(resource, record(item).kind),
          })
        }
      } catch {
        // A missing reference can still be replaced via the picker.
      }
    }
    void loadSelected(selectedId)
    return () => {
      active = false
    }
  }, [optionLabel, selectedName, resolveSelected, resource, selectedFromPage, selectedId])

  const selected =
    selectedFromPage ||
    (resolvedOption?.id === selectedId ? resolvedOption : undefined) ||
    (selectedId
      ? { id: selectedId, label: selectedName || messages.editor.selectedNameUnavailable }
      : null)
  return (
    <Stack spacing={1}>
      <Autocomplete
        size="small"
        disabled={disabled}
        disableClearable={mandatory && selected !== null}
        options={options}
        value={selected}
        getOptionLabel={(option) => option.label}
        renderOption={({ key, ...props }, option) => (
          <Box key={String(key)} component="li" {...props} sx={{ gap: 1 }}>
            {option.entity && <EntityIcon entity={option.entity} />}
            {option.label}
          </Box>
        )}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        loading={busy}
        onOpen={() => {
          if (options.length === 0 && !busy) {
            void load()
          }
        }}
        onChange={(_, option) => {
          if (!option && mandatory) {
            return
          }
          onChange(option?.id || null, option?.label)
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            sx={
              resource === 'track-collections'
                ? fieldLabelColorSx(adminColor('entity', 'trackCollection'))
                : undefined
            }
            slotProps={{
              inputLabel: { ...params.InputLabelProps, required: mandatory },
              ...(compact &&
                selected?.entity && {
                  input: {
                    ...params.InputProps,
                    startAdornment: (
                      <>
                        <EntityIcon entity={selected.entity} />
                        {params.InputProps.startAdornment}
                      </>
                    ),
                  },
                }),
            }}
            label={label.replaceAll('_', ' ')}
            error={invalid}
            required={required}
            helperText={helperText || (!compact && messages.searchLoadedRecordsLoadMoreTo)}
          />
        )}
      />
      {!disabled &&
        ((!compact && total === undefined) || (total !== undefined && options.length < total)) && (
          <Button
            disabled={busy}
            variant="outlined"
            onClick={() => {
              void load()
            }}
          >
            {busy ? messages.loading : messages.loadMoreRecords}
          </Button>
        )}
      {error && <AdminMessage message={error} severity="error" />}
    </Stack>
  )
}
