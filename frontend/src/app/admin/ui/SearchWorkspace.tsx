'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from 'react'
import { IconButton, Button, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import { IconKeyboard, IconX } from '@tabler/icons-react'
import { hasLocale } from 'next-intl'
import type { FromSchema, NormalizeOAS } from 'fets'

import { EditorFieldRow, EditorFormGroup } from './EditorFieldRow'
import { useAdminPageVisible } from './AdminPage'
import { AdminDialog } from './AdminDialog'

import { LanguageIndicator } from './LanguageIndicator'
import {
  DirectoryGroup,
  DirectoryLink,
  DirectoryRow,
  EntityDirectoryPresentation,
} from './EntityList/DirectoryParts'
import { RelationshipPanel } from './EntityList/Relations'
import { TagRelationships } from './Tags/TagUsage'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { entityHref, searchInputId } from '@/admin/routes'
import { routing } from '@/i18n/routing'
import type { openapi } from '@/generated/openapi'

type Hit = FromSchema<NormalizeOAS<typeof openapi>['components']['schemas']['SearchHit']>
const labels = messages.globalSearch
const limit = 8

const storageKey = 'knut-vandrar.admin.search.query'

export function SearchWorkspace() {
  const [helpOpen, setHelpOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [answer, setAnswer] = useState<{ term: string; hits: Hit[]; error?: boolean }>()
  const [attempt, setAttempt] = useState(0)
  const term = query.trim()
  const input = useRef<HTMLInputElement>(null)
  const visible = useAdminPageVisible()
  const header = useRef<HTMLDivElement>(null)
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      !['ArrowDown', 'ArrowUp'].includes(event.key) ||
      !(event.target instanceof HTMLElement)
    ) {
      return
    }
    const primary = 'a[data-primary-link]'
    const from = event.target
    if (from !== input.current && !from.matches(primary)) {
      return
    }
    const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>(primary)]
    if (links.length === 0) {
      return
    }
    event.preventDefault()
    const index = links.findIndex((link) => link === from)
    const next = index + (event.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) {
      input.current?.focus({ preventScroll: true })
      return
    }
    const link = links.at(next)
    link?.focus({ preventScroll: true })
  }

  function revealResult(event: FocusEvent<HTMLDivElement>) {
    const item = event.target.closest('li')
    if (!item || !header.current) {
      return
    }
    const row = item.getBoundingClientRect()
    const top = header.current.getBoundingClientRect().bottom
    const visual = window.visualViewport
    const bottom = visual ? visual.offsetTop + visual.height : window.innerHeight
    if (row.top < top || row.height > bottom - top) {
      window.scrollBy(0, row.top - top)
    } else if (row.bottom > bottom) {
      window.scrollBy(0, row.bottom - bottom)
    }
  }

  const restoreInput = useCallback((field: HTMLInputElement | null) => {
    input.current = field
    if (!field) {
      return
    }
    try {
      setQuery(localStorage.getItem(storageKey)?.slice(0, 120) ?? '')
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }, [])
  useEffect(() => {
    if (visible) {
      input.current?.focus()
    }
  }, [visible])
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

  let status = term ? messages.loading : ''
  if (current) {
    status = current.error
      ? labels.error
      : current.hits.length > 0
        ? labels.count.replace('{count}', String(current.hits.length))
        : labels.noResults
  }

  function changeQuery(value: string) {
    if (value.trim() !== term) {
      setAnswer(undefined)
    }
    setQuery(value)
    try {
      if (value) {
        localStorage.setItem(storageKey, value)
      } else {
        localStorage.removeItem(storageKey)
      }
    } catch {
      // Search remains available when the browser disallows storage.
    }
  }

  return (
    <Stack
      spacing={1.5}
      onKeyDown={move}
      onFocus={revealResult}
      sx={{
        minWidth: 0,
      }}
    >
      <Stack direction="row" alignItems="center" spacing={1}>
        <Typography component="h1" variant="h5">
          {labels.title}
        </Typography>
        <IconButton
          aria-label={labels.shortcuts}
          title={labels.shortcuts}
          onClick={() => {
            setHelpOpen(true)
          }}
        >
          <IconKeyboard aria-hidden />
        </IconButton>
      </Stack>
      <Stack
        ref={header}
        sx={{
          position: 'sticky',
          top: 'var(--viewport-top, 0px)',
          zIndex: (theme) => theme.zIndex.appBar,
          bgcolor: 'background.default',
          pt: (theme) => `max(${theme.spacing(1)}, env(safe-area-inset-top))`,
          pb: 1,
          // Leave the clear action accessible beside the mobile environment badge.
          pr: { xs: 8, md: 0 },
        }}
      >
        <EditorFormGroup width="full">
          <EditorFieldRow stacked>
            <TextField
              id={searchInputId}
              inputRef={restoreInput}
              label={labels.field}
              value={query}
              onChange={(event) => {
                changeQuery(event.target.value)
              }}
              slotProps={{
                htmlInput: { maxLength: 120 },
                input: {
                  endAdornment: query ? (
                    <InputAdornment position="end">
                      <IconButton
                        size="small"
                        edge="end"
                        aria-label={labels.clear}
                        title={labels.clear}
                        onClick={() => {
                          changeQuery('')
                          input.current?.focus()
                        }}
                      >
                        <IconX aria-hidden />
                      </IconButton>
                    </InputAdornment>
                  ) : undefined,
                },
              }}
            />
          </EditorFieldRow>
        </EditorFormGroup>
      </Stack>
      <Typography
        role="status"
        variant="listingMetadata"
        color="text.secondary"
        sx={{ minHeight: '1lh' }}
      >
        {status}
      </Typography>
      {current?.error && (
        <Button
          onClick={() => {
            setAnswer(undefined)
            setAttempt((value) => value + 1)
          }}
        >
          {messages.retry}
        </Button>
      )}
      <EntityDirectoryPresentation>
        {Array.from(groups, ([entity, hits]) => (
          <DirectoryGroup key={entity} title={labels.groups[entity]} entity={entity}>
            {hits.map((hit) => (
              <DirectoryRow
                key={hit.id}
                columns={
                  hit.related || hit.tag_usage?.length
                    ? { xs: 'minmax(0,1fr)', sm: 'minmax(0,1fr) minmax(0,2fr)' }
                    : undefined
                }
              >
                <Stack sx={{ minWidth: 0 }}>
                  <DirectoryLink
                    primary
                    href={entityHref(hit)}
                    leading={
                      hasLocale(routing.locales, hit.locale) ? (
                        <LanguageIndicator locale={hit.locale} />
                      ) : undefined
                    }
                  >
                    {hit.title || messages.entityList.untitled}
                  </DirectoryLink>
                  <MatchedTranslation text={hit.matched_text} locale={hit.matched_locale} />
                </Stack>
                {hit.entity === 'tag' && Boolean(hit.tag_usage?.length) && (
                  <TagRelationships
                    path={'/' + hit.id}
                    name={hit.title ?? ''}
                    summaries={hit.tag_usage ?? []}
                    totals
                  />
                )}
                {hit.related && !hit.tag_usage?.length && (
                  <RelationshipPanel
                    links={[{ ...hit.related, name: hit.related.title }]}
                    renderLink={(link) => (
                      <>
                        <DirectoryLink href={link.href ?? entityHref(link)}>
                          {link.name}
                        </DirectoryLink>
                        <MatchedTranslation
                          text={hit.related?.matched_text}
                          locale={hit.related?.matched_locale}
                        />
                      </>
                    )}
                  />
                )}
              </DirectoryRow>
            ))}
          </DirectoryGroup>
        ))}
      </EntityDirectoryPresentation>
      {[...groups.values()].some((group) => group.length === limit) && (
        <Typography variant="listingMetadata">
          {labels.limit.replace('{limit}', String(limit))}
        </Typography>
      )}
      <AdminDialog
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false)
        }}
        title={labels.shortcuts}
        actions={
          <Button
            variant="contained"
            onClick={() => {
              setHelpOpen(false)
            }}
          >
            {labels.close}
          </Button>
        }
      >
        {labels.reference}
      </AdminDialog>
    </Stack>
  )
}

function MatchedTranslation({ text, locale }: { text?: string | null; locale?: string | null }) {
  if (!text || !hasLocale(routing.locales, locale)) {
    return null
  }
  return (
    <Stack direction="row" sx={{ px: 0.75, minWidth: 0 }} alignItems="center">
      <LanguageIndicator locale={locale} />
      <Typography
        variant="listingMetadata"
        color="text.secondary"
        lang={locale}
        noWrap
        title={text}
      >
        {text}
      </Typography>
    </Stack>
  )
}
