'use client'

import { useContext, useCallback, useEffect, useRef, useState } from 'react'
import { Autocomplete, Box, Button, Stack, TextField, createFilterOptions } from '@mui/material'
import { IconChevronDown, IconX } from '@tabler/icons-react'
import { useInitialAdminRead } from '../AdminPage/AdminPage'
import { EditorSectionOpen } from '../EditorSection/EditorSection'
import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { EntityIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import { DraftBadge } from '../DraftBadge/DraftBadge'

import { AdminMessage } from '../AdminMessage/AdminMessage'
import styles from './ReferenceField.module.scss'
import { EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import { resourceIdentity, type Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'

import { api, ApiError } from '@/admin/client'
import { adminFieldLabel, record, text, title, type Json } from '@/admin/resources'

type ReferenceOption = { id: string; label: string; entity?: Identity; draft?: boolean }

const PAGE_SIZE = 20
const filterOptions = createFilterOptions<ReferenceOption>()
const getOptionLabel = (option: ReferenceOption) => option.label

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
  missing,
  optionLabel,
  resolveSelected = true,
  plainIndicators = false,
  placeholder,
  selectedName,
  value,
  onChange,
  required,
  mandatory = required,
  label,
}: {
  resource: string
  filters?: Record<string, string>
  disabled?: boolean
  error?: boolean
  missing?: boolean
  helperText?: string
  optionLabel?: (value: Json) => string
  selectedName?: string
  resolveSelected?: boolean
  plainIndicators?: boolean
  placeholder?: string
  value: Json
  onChange: (value: Json, label?: string) => void
  mandatory?: boolean
  required: boolean
  label: string
}) {
  const [options, setOptions] = useState<ReferenceOption[]>([])
  const [hasMore, setHasMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const loading = useRef(false)
  const filterParams = new URLSearchParams(filters).toString()
  const load = useCallback(async () => {
    if (loading.current || !hasMore || disabled) {
      return
    }

    loading.current = true
    setBusy(true)
    setError('')
    try {
      const params = new URLSearchParams(filterParams)
      params.set('locale', EDITORIAL_SOURCE_LOCALE)
      params.set('limit', text(PAGE_SIZE))
      params.set('offset', text(options.length))
      const page = record(await api(`${resource}?${params}`))
      const entries = Array.isArray(page.items) ? page.items : []
      setOptions((previous) => [
        ...previous,
        ...entries.map((item) => ({
          id: text(record(item).id),
          entity: resourceIdentity(resource, record(item).kind),
          label: referenceName(item, optionLabel),
          draft: record(item).published === false,
        })),
      ])
      setHasMore(entries.length > 0 && options.length + entries.length < Number(page.total))
    } catch (error) {
      setError(error instanceof Error ? error.message : messages.unableToLoadOptions)
    } finally {
      loading.current = false
      setBusy(false)
    }
  }, [disabled, filterParams, hasMore, optionLabel, options.length, resource])

  const matches = filterOptions(options, { inputValue: query, getOptionLabel })
  const shouldSearchNextPage = query.trim().length > 0 && matches.length < PAGE_SIZE

  useEffect(() => {
    if (!open || !shouldSearchNextPage || !hasMore || busy || error) {
      return
    }

    // A client-side filter can leave too few matches to scroll to the next page.
    const timer = setTimeout(() => void load(), 250)

    return () => {
      clearTimeout(timer)
    }
  }, [open, query, shouldSearchNextPage, hasMore, busy, error, load])

  const selectedFromPage = options.find((option) => option.id === value)
  const selectedId = typeof value === 'string' ? value : null
  const resolveName = useCallback(
    async (signal: AbortSignal) => {
      if (!selectedId) {
        return null
      }
      try {
        const item = await api(
          `${resource}/${encodeURIComponent(selectedId)}?locale=${EDITORIAL_SOURCE_LOCALE}`,
          'GET',
          undefined,
          signal,
        )
        const name = referenceName(item, optionLabel)

        return name
          ? {
              id: selectedId,
              label: name,
              entity: resourceIdentity(resource, record(item).kind),
              draft: record(item).published === false,
            }
          : null
      } catch (error_) {
        if (error_ instanceof ApiError && error_.status === 404) {
          return null
        }
        throw error_
      }
    },
    [optionLabel, resource, selectedId],
  )
  const needsName = Boolean(
    resolveSelected &&
    selectedId &&
    !selectedFromPage &&
    (!selectedName || resource === 'locations' || resource === 'track-collections'),
  )
  const {
    data: resolvedOption,
    refreshing,
    error: nameError,
    refresh,
  } = useEditorRead(needsName ? resolveName : undefined)
  const openSection = useContext(EditorSectionOpen)
  useInitialAdminRead({
    pending: openSection && needsName && refreshing,
    error: openSection && nameError,
    retry: refresh,
  })

  const selected =
    selectedFromPage ||
    (resolvedOption?.id === selectedId ? resolvedOption : undefined) ||
    (selectedId
      ? {
          id: selectedId,
          label: selectedName || messages.editor.selectedNameUnavailable,
          entity: resourceIdentity(resource),
        }
      : null)

  return (
    <Stack spacing={1}>
      {nameError && <ReadError message={nameError} retry={refresh} />}
      <Autocomplete
        disabled={disabled}
        disableClearable={mandatory && selected !== null}
        options={options}
        value={selected}
        getOptionLabel={getOptionLabel}
        filterOptions={filterOptions}
        popupIcon={plainIndicators ? <IconChevronDown size={18} aria-hidden /> : undefined}
        clearIcon={plainIndicators ? <IconX size={17} aria-hidden /> : undefined}
        loadingText={messages.loading}
        noOptionsText={shouldSearchNextPage && hasMore && !error ? messages.loading : undefined}
        renderOption={({ key, ...props }, option) => (
          <Box
            key={String(key)}
            component="li"
            {...props}
            className={[styles.option, props.className].filter(Boolean).join(' ')}
          >
            {option.entity && <EntityIcon entity={option.entity} />}
            {option.draft && <DraftBadge />}
            {option.label}
          </Box>
        )}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        loading={busy}
        onOpen={() => {
          setOpen(true)
          if (options.length === 0) {
            void load()
          }
        }}
        onClose={() => {
          setOpen(false)
          setQuery('')
        }}
        onInputChange={(_, input, reason) => {
          if (reason === 'input' || reason === 'clear') {
            setQuery(input)
          }
        }}
        onHighlightChange={(_, option, reason) => {
          if (reason === 'keyboard' && option && option === matches.at(-1) && !error) {
            void load()
          }
        }}
        slotProps={{
          popupIndicator: plainIndicators ? { disableRipple: true, title: undefined } : undefined,
          clearIndicator: plainIndicators ? { disableRipple: true } : undefined,
          listbox: {
            className: styles.listbox,
            onScroll: (event) => {
              const list = event.currentTarget
              if (list.scrollHeight - list.clientHeight - list.scrollTop <= 48 && !error) {
                void load()
              }
            },
          },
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
            placeholder={placeholder}
            data-admin-field-missing={(missing && !invalid) || undefined}
            slotProps={{
              ...params.slotProps,
              inputLabel: { ...params.slotProps.inputLabel, required: mandatory },
              htmlInput: {
                ...params.slotProps.htmlInput,
                'aria-required': mandatory || required || undefined,
              },
              ...(selected?.entity && {
                input: {
                  ...params.slotProps.input,
                  startAdornment: (
                    <>
                      <Stack component="span" direction="row" className={styles.selection}>
                        <EntityIcon entity={selected.entity} />
                        {selected.draft && <DraftBadge />}
                      </Stack>
                      {params.slotProps.input.startAdornment}
                    </>
                  ),
                },
              }),
            }}
            label={adminFieldLabel(label)}
            error={invalid}
            required={required}
            helperText={helperText}
          />
        )}
      />
      {error && (
        <>
          <AdminMessage message={error} severity="error" />
          <Button disabled={disabled || busy} variant="outlined" onClick={() => void load()}>
            {messages.retry}
          </Button>
        </>
      )}
    </Stack>
  )
}
