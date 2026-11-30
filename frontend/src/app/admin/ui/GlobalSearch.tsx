'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import type { FromSchema, NormalizeOAS } from 'fets'

import { EntityIcon } from './EntityList/DirectoryParts'
import { api } from '@/admin/client'
import { entityResources, entityTint } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'
import type { openapi } from '@/generated/openapi'

type Hit = FromSchema<NormalizeOAS<typeof openapi>['components']['schemas']['SearchHit']>
const labels = messages.globalSearch
const limit = 8

function href(link: Pick<Hit, 'id' | 'entity' | 'hike_id'>) {
  const resource = entityResources[link.entity]
  return link.hike_id
    ? adminHref('hikes', link.hike_id, resource, link.id)
    : adminHref(resource, link.id)
}

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="admin-search-title"
    >
      {open && <SearchContents onClose={onClose} />}
    </Dialog>
  )
}

function move(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.metaKey ||
    event.nativeEvent.isComposing ||
    !(event.target instanceof HTMLElement) ||
    !event.target.matches('input, a[href]') ||
    !['ArrowDown', 'ArrowUp'].includes(event.key)
  ) {
    return
  }
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, a[href]')]
  const index = stops.indexOf(event.target)
  if (stops.length < 2 || index < 0) {
    return
  }
  event.preventDefault()
  const step = event.key === 'ArrowDown' ? 1 : -1
  stops[(index + step + stops.length) % stops.length].focus()
}

function SearchContents({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [answer, setAnswer] = useState<{ term: string; hits: Hit[]; error?: boolean }>()
  const [attempt, setAttempt] = useState(0)
  const term = query.trim()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  useEffect(() => {
    if (!term) {
      return
    }
    const controller = new AbortController()
    async function read() {
      try {
        const value = await api(
          'admin-search?' + new URLSearchParams({ q: term, limit: String(limit) }).toString(),
          'GET',
          undefined,
          controller.signal,
        )
        if (!controller.signal.aborted) {
          setAnswer({ term, hits: value as Hit[] })
        }
      } catch {
        if (!controller.signal.aborted) {
          setAnswer({ term, hits: [], error: true })
        }
      }
    }
    const timer = window.setTimeout(() => {
      void read()
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [term, attempt])
  const current = term && answer?.term === term ? answer : undefined
  const groups = Map.groupBy(current?.hits ?? [], (hit) => hit.entity)

  return (
    <>
      <DialogTitle id="admin-search-title">{labels.title}</DialogTitle>
      <DialogContent onKeyDown={move}>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <TextField
            inputRef={input}
            fullWidth
            label={labels.field}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <details>
            <summary>{labels.shortcuts}</summary>
            <Typography>{labels.reference}</Typography>
          </details>
          <Typography role="status" variant="listingMetadata">
            {current &&
              (current.error
                ? labels.error
                : current.hits.length > 0
                  ? labels.count.replace('{count}', String(current.hits.length))
                  : labels.noResults)}
          </Typography>
          {current?.error && (
            <Button
              onClick={() => {
                setAttempt((value) => value + 1)
              }}
            >
              {messages.retry}
            </Button>
          )}
          {Array.from(groups, ([entity, hits]) => (
            <Stack
              key={entity}
              component="section"
              spacing={0.75}
              sx={{
                borderInlineStart: `3px solid ${adminColor('entity', entity)}`,
                bgcolor: entityTint(entity),
                p: 1,
                overflowWrap: 'anywhere',
                '& a': {
                  display: 'inline-flex',
                  alignItems: 'center',
                  minHeight: { xs: 'var(--admin-touch-target)', md: 0 },
                },
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <EntityIcon entity={entity} />
                <Typography component="h3" variant="listingName">
                  {labels.groups[entity]}
                </Typography>
              </Stack>
              {hits.map((hit) => (
                <Box key={hit.id}>
                  <Link href={href(hit)} variant="listingRelationship">
                    {hit.title || messages.entityList.untitled}
                    {hit.locale && ` (${hit.locale})`}
                  </Link>
                  <Typography component="div" variant="listingMetadata" color="text.secondary">
                    {hit.name_match ? labels.nameMatch : labels.relatedMatch}
                    {hit.related && (
                      <>
                        {' '}
                        · {labels.related} {labels.types[hit.related.entity]} ·{' '}
                        <Link color="inherit" href={href(hit.related)}>
                          {hit.related.title}
                        </Link>
                      </>
                    )}
                  </Typography>
                </Box>
              ))}
            </Stack>
          ))}
          {[...groups.values()].some((group) => group.length === limit) && (
            <Typography variant="listingMetadata">
              {labels.limit.replace('{limit}', String(limit))}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{labels.close}</Button>
      </DialogActions>
    </>
  )
}
