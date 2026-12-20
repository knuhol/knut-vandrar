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
import { IconDots } from '@tabler/icons-react'

import { AdminDialog } from '../../AdminDialog/AdminDialog'
import styles from './ListOptions.module.scss'
import {
  DEFAULT_HIKE_SORT,
  listingFilters,
  listingSorts,
  type EntityListingResource,
} from '@/admin/listings'
import messages from '@/admin/messages/en.json'

const labels = messages.entityList

function ListOptionFields({ children }: { children: ReactNode }) {
  return (
    <Box className={styles.options}>
      <Stack className={styles.fields}>{children}</Stack>
    </Box>
  )
}

export function useListOptionsDialog(reset: () => void) {
  const [open, setOpen] = useState(false)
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

  return { open, setOpen }
}

export function useListOptions(resource: EntityListingResource) {
  const defaultSort = resource === 'hikes' ? DEFAULT_HIKE_SORT : 'title-asc'
  const [sort, setSort] = useState(defaultSort)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const reset = useCallback(() => {
    setSort(defaultSort)
    setSearch('')
    setStatus('')
  }, [defaultSort])
  const dialog = useListOptionsDialog(reset)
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
    ...dialog,
    active,
    reset,
  }
}
type Options = ReturnType<typeof useListOptions>

export function ListFilter<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: Value
  options: readonly { value: Value; label: string; icon?: ReactNode }[]
  onChange: (value: Value) => void
}) {
  return (
    <TextField
      select
      label={label}
      value={value}
      onChange={(event) => {
        const selected = options.find((option) => option.value === event.target.value)
        if (selected) {
          onChange(selected.value)
        }
      }}
      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
    >
      {options.map((option) => (
        <MenuItem key={option.value} value={option.value}>
          {option.icon ? (
            <Stack component="span" direction="row" className={styles.optionSummary}>
              {option.icon}
              {option.label}
            </Stack>
          ) : (
            option.label
          )}
        </MenuItem>
      ))}
    </TextField>
  )
}

function DirectoryFields({
  options,
  label,
  search,
}: {
  options: Options
  label: string
  search: React.RefObject<HTMLInputElement | null>
}) {
  const filter = listingFilters[options.resource]

  return (
    <>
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
        <ListFilter
          label={filter.label}
          value={options.status}
          onChange={options.setStatus}
          options={[
            { value: '', label: filter.all },
            ...Object.entries(filter.options).map(([value, name]) => ({
              value,
              label: name,
            })),
          ]}
        />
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
    </>
  )
}

type ListOptionsProps =
  | { options: Options; label: string; children?: never; invalid?: never }
  | {
      label?: never
      options: Pick<Options, 'active' | 'reset' | 'open' | 'setOpen'>
      children: ReactNode
      invalid?: boolean
    }

export function ListOptions({ options, label, children, invalid }: ListOptionsProps) {
  const search = useRef<HTMLInputElement>(null)
  const title =
    label !== undefined && options.resource === 'locations'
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
          <IconDots size={20} />
        </IconButton>
      </Tooltip>
      <AdminDialog
        open={options.open}
        onClose={() => {
          options.setOpen(false)
        }}
        title={title}
        focusOnOpen={label !== undefined ? search : undefined}
        actions={
          <>
            <Button
              variant="contained"
              disabled={invalid}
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
            {label !== undefined ? (
              <DirectoryFields options={options} label={label} search={search} />
            ) : (
              children
            )}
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

export function AppliedOptions({
  options,
  total,
}: {
  options: Pick<Options, 'active' | 'reset'>
  total: number
}) {
  return options.active ? (
    <Stack direction="row" className={styles.activeOptions}>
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
