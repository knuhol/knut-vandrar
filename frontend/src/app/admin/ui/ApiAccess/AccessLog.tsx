import { useCallback, useState } from 'react'
import { Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { IconArrowDown, IconChevronDown } from '@tabler/icons-react'
import { EntityIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import {
  OrderPageButtons,
  OrderPageSize,
  pageSizes,
} from '../EditorTablePagination/EditorTablePagination'
import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { accessRequest, localBoundary, type Credential, type EventRow } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const outcomes = { successful: copy.successful, failed: copy.failedOutcome, denied: copy.denied }

const eventTime = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function operationLabel(row: EventRow) {
  const operation =
    row.field && (row.operation === 'update_hike_text' || row.operation === 'update_photo_text')
      ? row.field
      : row.operation
  const labels: Record<string, string> = copy.operations

  return (
    labels[operation] ??
    row.operation.charAt(0).toUpperCase() + row.operation.slice(1).replaceAll('_', ' ')
  )
}

function EventEntry({
  row,
  expanded,
  onToggle,
}: {
  row: EventRow
  expanded: boolean
  onToggle: () => void
}) {
  const hike = row.hike_name || row.hike_id

  return (
    <div>
      <button className={styles.event} type="button" aria-expanded={expanded} onClick={onToggle}>
        <time dateTime={row.occurred_at}>{eventTime.format(new Date(row.occurred_at))}</time>
        <span className={styles.credential}>
          <span>{copy.credential}</span> {row.credential_name || copy.unknown}
        </span>
        <span className={styles.operation}>{operationLabel(row)}</span>
        <span className={styles.hike}>
          {hike && <EntityIcon entity="hike" size={16} />}
          {hike || '—'}
        </span>
        <Chip
          component="span"
          variant="outlined"
          className={styles[row.outcome]}
          label={outcomes[row.outcome]}
        />
        <IconChevronDown className={styles.chevron} size={24} aria-hidden />
      </button>
      {expanded && (
        <dl className={styles.details}>
          {[
            [copy.item, row.item_id],
            [copy.field, row.field],
            [copy.languages, row.locales?.toUpperCase()],
            [copy.env, row.environment.toUpperCase()],
            [copy.id, row.credential_id],
            [copy.correlation, row.id],
            [copy.operationKey, row.operation_id],
            [copy.hike, row.hike_id],
          ].map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
          {row.reason && (
            <div className={styles.reason}>
              <dt className={styles[row.outcome]}>{copy.reason}</dt>
              <dd>{row.reason}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  )
}

export function AccessLog({
  credentials,
  initial,
}: {
  credentials: Credential[]
  initial: string
}) {
  const [credential, setCredential] = useState(initial)
  const [outcome, setOutcome] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState<number>(pageSizes[0])
  const filtered = Boolean(credential || outcome || from || to)
  const [expanded, setExpanded] = useState('')
  const invalid = Boolean(from && to && from > to)
  const read = useCallback(
    (signal: AbortSignal) => {
      const params = new URLSearchParams({ page: String(page), page_size: String(size) })
      if (credential) {
        params.set('credential_id', credential)
      }
      if (outcome) {
        params.set('outcome', outcome)
      }
      if (from) {
        params.set('start', localBoundary(from))
      }
      if (to) {
        params.set('end', localBoundary(to, true))
      }

      return accessRequest<{ items: EventRow[]; total: number }>(
        'events?' + params.toString(),
        'GET',
        undefined,
        signal,
      )
    },
    [page, size, credential, outcome, from, to],
  )
  const result = useEditorRead(invalid ? undefined : read)
  const rows = result.data?.items
  const total = result.data?.total ?? 0
  const start = (page - 1) * size
  const end = start + (rows?.length ?? 0)

  return (
    <Stack spacing={2} className={styles.log}>
      <div className={styles.filters}>
        <TextField
          select
          label={copy.credential}
          value={credential}
          onChange={(event) => {
            setCredential(event.target.value)
            setPage(1)
          }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">{copy.allCredentials}</MenuItem>
          {credentials.map((row) => (
            <MenuItem key={row.id} value={row.id}>
              {row.name}
              {row.revoked_at ? ' · ' + copy.revoked : ''}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label={copy.outcome}
          value={outcome}
          onChange={(event) => {
            setOutcome(event.target.value)
            setPage(1)
          }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">{copy.allOutcomes}</MenuItem>
          {Object.entries(outcomes).map(([key, label]) => (
            <MenuItem key={key} value={key}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          type="date"
          label={copy.from}
          value={from}
          onChange={(event) => {
            setFrom(event.target.value)
            setPage(1)
          }}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          label={copy.to}
          value={to}
          onChange={(event) => {
            setTo(event.target.value)
            setPage(1)
          }}
          error={invalid}
          helperText={invalid && copy.filterError}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Button
          variant="text"
          disabled={!filtered}
          onClick={() => {
            setCredential('')
            setOutcome('')
            setFrom('')
            setTo('')
            setPage(1)
            setExpanded('')
          }}
        >
          {copy.clearFilters}
        </Button>
      </div>
      <Typography variant="body2" color="text.secondary">
        <span className={styles.mobileOrder}>{copy.newestFirst} · </span>
        {copy.timesIn.replace('{zone}', eventTime.resolvedOptions().timeZone)}
      </Typography>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {result.refreshing && !invalid && <p role="status">{messages.loading}</p>}
      {rows?.length === 0 && <p>{filtered ? copy.noMatches : copy.empty}</p>}
      {rows && rows.length > 0 && (
        <div className={styles.table}>
          <div className={styles.tableHead}>
            <span>
              {copy.timestamp} <IconArrowDown size={14} aria-label={copy.newestFirst} />
            </span>
            <span>{copy.credential}</span>
            <span>{copy.operation}</span>
            <span>{copy.hike}</span>
            <span>{copy.outcome}</span>
          </div>
          {rows.map((row) => (
            <EventEntry
              key={row.id}
              row={row}
              expanded={expanded === row.id}
              onToggle={() => {
                setExpanded(expanded === row.id ? '' : row.id)
              }}
            />
          ))}
        </div>
      )}
      {rows && (total > 0 || page > 1) && (
        <Stack direction="row" className={styles.pagination}>
          <Typography variant="body2" color="text.secondary">
            {messages.entityList.pageRange
              .replace('{first}', String(Math.min(start + 1, total)))
              .replace('{last}', String(Math.min(end, total)))
              .replace('{total}', String(total))}
          </Typography>
          <OrderPageSize
            size={size}
            disabled={result.refreshing}
            label={messages.templatePreparation.itemsPerPage}
            onChange={(nextSize) => {
              setSize(nextSize)
              setPage(Math.floor(start / nextSize) + 1)
            }}
          />
          <OrderPageButtons
            previousDisabled={page <= 1 || result.refreshing}
            nextDisabled={end >= total || result.refreshing}
            onPrevious={() => {
              setPage(page - 1)
            }}
            onNext={() => {
              setPage(page + 1)
            }}
          />
        </Stack>
      )}
      <Typography variant="body2" color="text.secondary">
        {copy.retention}
      </Typography>
    </Stack>
  )
}
