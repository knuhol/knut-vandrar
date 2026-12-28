import { useCallback, useState } from 'react'
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  Stack,
  Typography,
} from '@mui/material'
import { IconArrowDown, IconChevronDown } from '@tabler/icons-react'
import { EditorReadOnlyFields } from '../EditorFieldRow/EditorFieldRow'
import { EntityIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import {
  OrderPageButtons,
  OrderPageSize,
  pageSizes,
} from '../EditorTablePagination/EditorTablePagination'
import { AppliedOptions } from '../EntityList/ListOptions/ListOptions'
import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { outcomes, type LogOptions } from './AccessLogOptions'
import { accessRequest, localBoundary, type EventRow } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const tones = { successful: 'success', failed: 'error', denied: 'warning' } as const

const eventTime = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function operationLabel(row: EventRow) {
  if (row.operation === 'update_location_text' && row.field === 'description_markdown') {
    return copy.operations.locationDescription
  }
  const operation = row.field && row.operation.endsWith('_text') ? row.field : row.operation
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
  const name = row.location_name || row.location_id || row.hike_name || row.hike_id
  let entity: keyof typeof copy.entityTypes = 'hike'
  if (row.location_id) {
    entity = 'location'
    if (row.location_kind === 'area') {
      entity = 'hikingArea'
    } else if (row.location_kind === 'trail') {
      entity = 'trail'
    }
  }

  return (
    <Accordion
      expanded={expanded}
      onChange={onToggle}
      disableGutters
      elevation={0}
      className={styles.entry}
    >
      <AccordionSummary expandIcon={<IconChevronDown size={16} />}>
        <Typography component="span" className={styles.event}>
          <time dateTime={row.occurred_at}>{eventTime.format(new Date(row.occurred_at))}</time>
          <span className={styles.credential}>
            <span>{copy.credential}</span> {row.credential_name || copy.unknown}
          </span>
          <span className={styles.operation}>{operationLabel(row)}</span>
          <span className={styles.entity}>
            {name && entity !== 'location' && <EntityIcon entity={entity} size={16} />}
            {name && <span className={styles.type}>{copy.entityTypes[entity]} </span>}
            {name || '—'}
          </span>
          <Chip
            component="span"
            variant="outlined"
            color={tones[row.outcome]}
            label={outcomes[row.outcome]}
          />
        </Typography>
      </AccordionSummary>
      <AccordionDetails>
        <EditorReadOnlyFields
          align="start"
          width="full"
          monospace
          rows={[
            { label: copy.item, value: row.item_id },
            { label: copy.field, value: row.field },
            { label: copy.languages, value: row.locales?.toUpperCase() },
            { label: copy.env, value: row.environment.toUpperCase() },
            { label: copy.id, value: row.credential_id },
            { label: copy.correlation, value: row.id },
            { label: copy.operationKey, value: row.operation_id },
            { label: copy.entityId, value: row.location_id || row.hike_id },
            { label: copy.reason, value: row.reason },
          ].filter(({ value }) => value)}
        />
      </AccordionDetails>
    </Accordion>
  )
}

export function AccessLog({ options }: { options: LogOptions }) {
  const {
    filters: { credential, outcome, from, to },
    page,
    setPage,
    invalid,
  } = options
  const [size, setSize] = useState<number>(pageSizes[0])
  const [expanded, setExpanded] = useState('')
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
      <AppliedOptions options={options} total={total} />
      {invalid && <Typography color="error">{copy.filterError}</Typography>}
      <Typography variant="body2" color="text.secondary">
        <span className={styles.mobileOrder}>{copy.newestFirst} · </span>
        {copy.timesIn.replace('{zone}', eventTime.resolvedOptions().timeZone)}
      </Typography>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {result.refreshing && !invalid && <Typography role="status">{messages.loading}</Typography>}
      {rows?.length === 0 && (
        <Typography>{options.active ? copy.noMatches : copy.empty}</Typography>
      )}
      {rows && rows.length > 0 && (
        <div className={styles.table}>
          <Typography variant="subtitle2" component="div" className={styles.tableHead}>
            <span>
              {copy.timestamp} <IconArrowDown size={14} aria-label={copy.newestFirst} />
            </span>
            <span>{copy.credential}</span>
            <span>{copy.operation}</span>
            <span>{copy.entity}</span>
            <span>{copy.outcome}</span>
          </Typography>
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
