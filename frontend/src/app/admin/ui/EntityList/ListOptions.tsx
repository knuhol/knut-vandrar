import { useCallback, useEffect, useId, useState } from 'react'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { Ellipsis } from 'lucide-react'

import { EditorFieldRow } from '../EditorFieldRow'
import { listingFilters, listingSorts, type EntityListingResource } from '@/admin/listings'
import messages from '@/admin/messages/en.json'

const labels = messages.entityList

export function useListOptions(resource: EntityListingResource) {
  const defaultSort = resource === 'hikes' ? 'recent' : 'title-asc'
  const [sort, setSort] = useState(defaultSort)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState(false)
  const reset = useCallback(() => {
    setSort(defaultSort)
    setSearch('')
    setStatus('')
  }, [defaultSort])
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        reset()
        setOpen(false)
      }
    }
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pageshow', restore)
    }
  }, [reset])
  const active = [
    search.trim(),
    listingFilters[resource]?.options[status],
    sort !== defaultSort && listingSorts(resource)[sort],
  ]
    .filter(Boolean)
    .join(messages.separator)
  return {
    resource,
    sort,
    setSort,
    search,
    setSearch,
    status,
    setStatus,
    open,
    setOpen,
    active,
    reset,
  }
}
type Options = ReturnType<typeof useListOptions>

export function ListOptions({ options, label }: { options: Options; label: string }) {
  const id = useId()
  const filter = listingFilters[options.resource]
  const title =
    options.resource === 'locations'
      ? messages.locationDirectory.listOptions
      : messages.directories.options
  return (
    <>
      <Tooltip title={title}>
        <IconButton
          size="small"
          aria-label={title}
          aria-haspopup="dialog"
          onClick={() => {
            options.setOpen(true)
          }}
        >
          <Ellipsis size={20} />
        </IconButton>
      </Tooltip>
      <Dialog
        open={options.open}
        onClose={() => {
          options.setOpen(false)
        }}
        aria-labelledby={id}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle id={id}>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <EditorFieldRow compact>
              <TextField
                size="small"
                type="search"
                label={labels.search.replace('{resource}', label.toLowerCase())}
                value={options.search}
                onChange={(event) => {
                  options.setSearch(event.target.value)
                }}
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
            </EditorFieldRow>
            {filter && (
              <EditorFieldRow compact>
                <TextField
                  size="small"
                  select
                  label={filter.label}
                  value={options.status}
                  onChange={(event) => {
                    options.setStatus(event.target.value)
                  }}
                  slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                >
                  <MenuItem value="">{filter.all}</MenuItem>
                  {Object.entries(filter.options).map(([value, name]) => (
                    <MenuItem key={value} value={value}>
                      {name}
                    </MenuItem>
                  ))}
                </TextField>
              </EditorFieldRow>
            )}
            <EditorFieldRow compact>
              <TextField
                size="small"
                select
                label={labels.sort}
                value={options.sort}
                onChange={(event) => {
                  options.setSort(event.target.value)
                }}
              >
                {Object.entries(listingSorts(options.resource)).map(([value, name]) => (
                  <MenuItem key={value} value={value}>
                    {name}
                  </MenuItem>
                ))}
              </TextField>
            </EditorFieldRow>
            {!options.active && (
              <Typography variant="caption" color="text.secondary">
                {messages.persistence.filterDefault}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions disableSpacing>
          <Button
            variant="contained"
            onClick={() => {
              options.setOpen(false)
            }}
          >
            {messages.locationDirectory.done}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            disabled={!options.active}
            onClick={options.reset}
          >
            {labels.reset}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

export function AppliedOptions({ options, total }: { options: Options; total: number }) {
  return options.active ? (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <Typography role="status" variant="body2">
        {[
          total === 1 ? labels.result : labels.resultCount.replace('{total}', String(total)),
          options.active,
        ].join(messages.separator)}
      </Typography>
      <Button size="small" variant="outlined" onClick={options.reset}>
        {labels.reset}
      </Button>
    </Stack>
  ) : null
}
