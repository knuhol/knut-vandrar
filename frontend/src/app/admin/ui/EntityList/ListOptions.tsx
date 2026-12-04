import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Box,
  Button,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { Ellipsis } from 'lucide-react'

import { AdminDialog } from '../AdminDialog'
import { editorFieldGap, pixels } from '../adminFormLayout'
import { listingFilters, listingSorts, type EntityListingResource } from '@/admin/listings'
import messages from '@/admin/messages/en.json'

const labels = messages.entityList
const optionColumns = { label: 192, gap: 16, input: 240, minimumInput: 160 } as const

function ListOptionFields({ children }: { children: ReactNode }) {
  const { label, gap, input, minimumInput } = optionColumns
  return (
    <Box sx={{ container: 'directoryOptions / inline-size', maxWidth: label + gap + input }}>
      <Stack
        gap={editorFieldGap}
        sx={{
          '& > .MuiTextField-root': {
            display: 'grid',
            gridTemplateColumns: `minmax(0, min(100%, ${pixels(input)}))`,
            columnGap: pixels(gap),
            alignItems: 'center',
            '& > .MuiInputLabel-root': { overflowWrap: 'anywhere' },
            '& > .MuiInputBase-root': { minWidth: 0 },
            [`@container directoryOptions (min-width: ${pixels(label + gap + minimumInput)})`]: {
              gridTemplateColumns: `${pixels(label)} minmax(0, 1fr)`,
            },
          },
        }}
      >
        {children}
      </Stack>
    </Box>
  )
}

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
  const search = useRef<HTMLInputElement>(null)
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
      <AdminDialog
        open={options.open}
        onClose={() => {
          options.setOpen(false)
        }}
        title={title}
        focusOnOpen={search}
        actions={
          <>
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
          </>
        }
      >
        <Stack spacing={2}>
          <ListOptionFields>
            <TextField
              inputRef={search}
              type="search"
              label={labels.search.replace('{resource}', label.toLowerCase())}
              value={options.search}
              onChange={(event) => {
                options.setSearch(event.target.value)
              }}
              slotProps={{ htmlInput: { maxLength: 120 } }}
            />
            {filter && (
              <TextField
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
            )}
            <TextField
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
          </ListOptionFields>
          {!options.active && (
            <Typography variant="caption" color="text.secondary">
              {messages.persistence.filterDefault}
            </Typography>
          )}
        </Stack>
      </AdminDialog>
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
