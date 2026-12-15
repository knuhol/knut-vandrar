import { useCallback, useState } from 'react'
import { MenuItem, Stack, TextField } from '@mui/material'
import { OrderPageButtons } from '../EditorTablePagination/EditorTablePagination'
import { ReadError } from '../ReadError'
import { useEditorRead } from '../useEditorRead'
import { accessRequest, localBoundary, stamp, type Credential, type EventRow } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const outcomes = { successful: copy.successful, failed: copy.failedOutcome, denied: copy.denied }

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
  const [expanded, setExpanded] = useState('')
  const invalid = Boolean(from && to && from > to)
  const read = useCallback(
    (signal: AbortSignal) => {
      const params = new URLSearchParams({ page: String(page) })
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
    [page, credential, outcome, from, to],
  )
  const result = useEditorRead(invalid ? undefined : read)
  const rows = result.data?.items

  return (
    <Stack spacing={2}>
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
      </div>
      {result.error && <ReadError message={result.error} retry={result.refresh} />}
      {result.refreshing && !invalid && <p role="status">{messages.loading}</p>}
      {rows?.length === 0 && (
        <p>{credential || outcome || from || to ? copy.noMatches : copy.empty}</p>
      )}
      {rows && rows.length > 0 && (
        <div>
          <div className={styles.tableHead}>
            {[copy.timestamp, copy.credential, copy.operation, copy.hike, copy.outcome].map(
              (label) => (
                <strong key={label}>{label}</strong>
              ),
            )}
          </div>
          {rows.map((row) => (
            <div key={row.id}>
              <button
                className={styles.event}
                type="button"
                aria-expanded={expanded === row.id}
                onClick={() => {
                  setExpanded(expanded === row.id ? '' : row.id)
                }}
              >
                <time dateTime={row.occurred_at}>{stamp(row.occurred_at)}</time>
                <span>{row.credential_name || copy.unknown}</span>
                <span>{row.operation.replaceAll('_', ' ')}</span>
                <span>{row.hike_name || row.hike_id || '—'}</span>
                <strong className={styles[row.outcome]}>{outcomes[row.outcome]}</strong>
              </button>
              {expanded === row.id && (
                <dl className={styles.details}>
                  {[
                    [copy.correlation, row.id],
                    [copy.operationKey, row.operation_id],
                    [copy.id, row.credential_id],
                    [copy.env, row.environment],
                    [copy.hike, row.hike_id],
                    [copy.item, row.item_id],
                    [copy.field, row.field],
                    [copy.languages, row.locales],
                    [copy.reason, row.reason],
                  ].map(
                    ([label, value], index) =>
                      value && (
                        <div key={index}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              )}
            </div>
          ))}
        </div>
      )}
      {(result.data?.total ?? 0) > 10 && (
        <>
          <span>
            {copy.page} {page} / {Math.ceil((result.data?.total ?? 0) / 10)}
          </span>
          <OrderPageButtons
            previousDisabled={page <= 1}
            nextDisabled={page * 10 >= (result.data?.total ?? 0)}
            onPrevious={() => {
              setPage(page - 1)
            }}
            onNext={() => {
              setPage(page + 1)
            }}
          />
        </>
      )}
      <small>{copy.retention}</small>
    </Stack>
  )
}
