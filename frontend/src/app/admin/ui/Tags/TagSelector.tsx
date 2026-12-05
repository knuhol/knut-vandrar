import { useContext, useId, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button, IconButton, Stack, Typography } from '@mui/material'
import { Tag, X } from 'lucide-react'

import { useInitialAdminRead } from '../AdminPage'
import { EditorSectionOpen } from '../EditorSection'
import { Panel } from '../EditorPanels'
import { OperationStatus } from '../PersistenceControls'
import { SearchInput } from '../SearchInput'
import { useEditorRead } from '../useEditorRead'
import { ReadError } from '../ReadError'
import { RelationshipPanel } from '../EntityList/Relations'
import { usageLink } from './TagUsage'
import { SupportedIcon } from '@/icons/SupportedIcon'
import {
  adminColor,
  adminControlOutline,
  adminOverlaySurface,
  adminTranslucentRow,
} from '@/admin/palette'
import { pluralCount } from '@/admin/plural'
import {
  readTagRegistry,
  tagNameSearch,
  type TagDefinition,
  type TagEntity,
  type TagUsage,
} from '@/admin/tags'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const pageSize = 20
const tagColor = adminColor('entity', 'tag')

export type TagChoice = {
  tag: TagDefinition
  action: 'add' | 'move' | 'assigned' | 'unavailable'
  reason?: string
  affected?: TagUsage[]
  pending?: boolean
}

export function matchTags<T extends { name: string; group_name?: string | null }>(
  tags: T[],
  query: string,
) {
  const term = tagNameSearch(query)
  return term.length >= 3
    ? tags.filter(
        ({ name, group_name }) =>
          tagNameSearch(name).includes(term) || tagNameSearch(group_name ?? '').includes(term),
      )
    : []
}

export function TagSelector({
  choices,
  select,
  onClose,
  query: controlledQuery,
  onQueryChange,
  membership = false,
}: {
  choices: TagChoice[]
  select: (tag: TagDefinition) => void
  onClose: () => void
  query?: string
  onQueryChange?: (query: string, limit: number) => void
  membership?: boolean
}) {
  const id = useId()
  const [localQuery, setLocalQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const [failure, setFailure] = useState('')
  const query = controlledQuery ?? localQuery
  const searching = tagNameSearch(query).length >= 3
  const matchingIds = new Set(
    matchTags(
      choices.map(({ tag }) => tag),
      query,
    ).map(({ id }) => id),
  )
  const filtered = choices.filter(({ tag }) => matchingIds.has(tag.id))
  const page = filtered.slice(0, limit)
  const status = !searching
    ? labels.searchMinimum
    : page.some(({ pending }) => pending)
      ? labels.checkingMembership
      : page.length === 0
        ? labels.noMatches
        : null
  const conflicts = new Map<string, TagUsage[]>()
  for (const { reason, affected, pending } of page) {
    if (reason && !pending) {
      conflicts.set(reason, [...(conflicts.get(reason) ?? []), ...(affected ?? [])])
    }
  }

  function changeQuery(next: string) {
    setLocalQuery(next)
    setLimit(pageSize)
    setFailure('')
    onQueryChange?.(next, pageSize)
  }

  function choose(tag: TagDefinition) {
    try {
      select(tag)
    } catch (error) {
      setFailure((error instanceof Error && error.message) || labels.selectionFailed)
      return
    }
    changeQuery('')
    onClose()
  }

  return (
    <Stack
      gap={1}
      sx={{
        width: membership ? '100%' : 'min(100%, 28rem)',
        p: 1,
        bgcolor: adminOverlaySurface,
        border: 1,
        borderColor: adminControlOutline,
        borderRadius: 1,
        containerType: 'inline-size',
      }}
    >
      <SearchInput label={labels.search} value={query} onChange={changeQuery} />
      {failure && <Alert severity="error">{failure}</Alert>}
      {page.length > 0 && (
        <Stack component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }} gap={0.25}>
          {page.map(({ tag, action, reason, pending }) => {
            const description =
              reason && !pending ? id + String([...conflicts.keys()].indexOf(reason)) : undefined
            return (
              <Box
                component="li"
                key={tag.id}
                sx={{
                  display: 'grid',
                  alignItems: 'center',
                  columnGap: 0.75,
                  gridTemplateColumns: 'auto minmax(0, 1fr) minmax(0, 7rem)',
                  ...(membership && {
                    '@container (min-width: 24rem)': {
                      gridTemplateColumns: 'auto minmax(0, 1fr) minmax(0, 0.8fr) 7rem',
                    },
                  }),
                  px: 0.75,
                  py: 0.375,
                  minHeight: (theme) => theme.spacing(5.5),
                  boxSizing: 'border-box',
                  borderRadius: 1,
                  bgcolor: adminTranslucentRow,
                }}
              >
                <Box sx={{ color: tagColor, display: 'flex' }}>
                  <SupportedIcon icon={tag.icon} size={18} />
                </Box>
                <Typography
                  noWrap
                  variant="listingRelationship"
                  title={tag.name}
                  color={action === 'unavailable' ? 'text.secondary' : 'text.primary'}
                >
                  {tag.name}
                </Typography>
                {membership && (
                  <Typography
                    noWrap
                    variant="listingMetadata"
                    color="text.secondary"
                    title={[
                      tag.group_name ?? labels.standalone,
                      pluralCount(tag.usage_count, labels.usageCount),
                    ].join(' · ')}
                    sx={{
                      gridColumn: '2',
                      gridRow: 2,
                      '@container (min-width: 24rem)': { gridColumn: 'auto', gridRow: 'auto' },
                    }}
                  >
                    {tag.group_name ?? labels.standalone} ·{' '}
                    {pluralCount(tag.usage_count, labels.usageCount)}
                  </Typography>
                )}
                {action === 'assigned' ? (
                  <Typography
                    variant="listingMetadata"
                    color="text.secondary"
                    sx={{ gridColumn: '-2', gridRow: 1, textAlign: 'end' }}
                  >
                    {labels.alreadyAssigned}
                  </Typography>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    sx={{
                      gridColumn: '-2',
                      gridRow: 1,
                      justifySelf: 'end',
                      alignSelf: 'center',
                      whiteSpace: 'nowrap',
                    }}
                    disabled={action === 'unavailable'}
                    aria-label={labels.actions[action] + ' ' + tag.name}
                    aria-describedby={description}
                    onClick={() => {
                      choose(tag)
                    }}
                  >
                    {labels.actions[action]}
                  </Button>
                )}
              </Box>
            )
          })}
        </Stack>
      )}
      <Typography
        role="status"
        variant="body2"
        color="text.secondary"
        sx={
          status
            ? undefined
            : {
                position: 'absolute',
                width: '1px',
                height: '1px',
                overflow: 'hidden',
                clipPath: 'inset(50%)',
              }
        }
      >
        {status}
      </Typography>
      {[...conflicts].map(([reason, affected], index) => {
        const byId = new Map(affected.map((entry) => [entry.id, usageLink(entry)]))
        const links = [...Map.groupBy(byId.values(), ({ entity }) => entity).values()]
        return (
          <Stack key={reason} gap={1}>
            <Alert severity="error" id={id + String(index)}>
              {reason}
            </Alert>
            {links.map((group) => (
              <RelationshipPanel key={group[0].entity} links={group} />
            ))}
          </Stack>
        )
      })}
      {filtered.length > limit && (
        <Button
          onClick={() => {
            const next = limit + pageSize
            setLimit(next)
            onQueryChange?.(query, next)
          }}
        >
          {labels.more}
        </Button>
      )}
    </Stack>
  )
}

export function EntityTagsPanel({
  entity,
  value,
  onChange,
  dirty,
  error,
}: {
  entity: TagEntity
  value: string[]
  onChange: (value: string[]) => void
  dirty?: boolean
  error?: string
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const assignedNamesNeeded = value.length > 0
  const {
    data,
    error: readError,
    refresh,
  } = useEditorRead(assignedNamesNeeded || open ? readTagRegistry : undefined)
  const openSection = useContext(EditorSectionOpen)
  useInitialAdminRead({
    pending: openSection && assignedNamesNeeded && !data && !readError,
    error: openSection && assignedNamesNeeded && readError,
    retry: refresh,
  })
  const tags = useMemo(() => data?.tags ?? [], [data])
  const assigned = tags.filter((tag) => value.includes(tag.id))
  const missing = data ? value.filter((id) => !tags.some((tag) => tag.id === id)) : []
  const byGroup = new Map(assigned.filter((tag) => tag.group_id).map((tag) => [tag.group_id, tag]))
  const choices = tags
    .filter((tag) => tag.applies_to == null || tag.applies_to.includes(entity))
    .map<TagChoice>((tag) => {
      const conflict = tag.group_id && byGroup.get(tag.group_id)
      if (value.includes(tag.id)) {
        return { tag, action: 'assigned' }
      }
      return conflict
        ? {
            tag,
            action: 'unavailable',
            reason: labels.removeFirst.replace('{name}', conflict.name),
          }
        : { tag, action: 'add' }
    })

  return (
    <Panel
      title={labels.title}
      icon={Tag}
      entity="tag"
      dirty={dirty}
      retainEntitySurface
      fieldPath="tag_ids"
    >
      {(assigned.length > 0 || missing.length > 0) && (
        <Stack direction="row" gap={0.75} flexWrap="wrap">
          {[...assigned, ...missing.map((id) => ({ id, name: labels.deleted, icon: 'tag' }))].map(
            (tag) => (
              <Stack
                key={tag.id}
                direction="row"
                alignItems="center"
                gap={0.5}
                sx={{
                  pl: 0.75,
                  pr: 0.25,
                  minHeight: 34,
                  minWidth: 0,
                  borderRadius: 1,
                  bgcolor: 'color-mix(in srgb, ' + tagColor + ' 8%, transparent)',
                  borderInlineStart: '2px solid ' + tagColor,
                }}
              >
                <Box component="span" sx={{ display: 'flex', color: tagColor, flexShrink: 0 }}>
                  <SupportedIcon icon={tag.icon} size={16} />
                </Box>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  {tag.name}
                </Typography>
                <IconButton
                  size="small"
                  aria-label={labels.removeAssignment.replace('{name}', tag.name)}
                  onClick={() => {
                    onChange(value.filter((current) => current !== tag.id))
                  }}
                >
                  <X size={14} />
                </IconButton>
              </Stack>
            ),
          )}
        </Stack>
      )}
      <Button
        ref={trigger}
        variant="outlined"
        sx={{ alignSelf: 'flex-start' }}
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current)
        }}
      >
        {labels.addTags}
      </Button>
      {open && !data && !readError && <OperationStatus label={messages.loading} />}
      {open && data && (
        <TagSelector
          choices={choices}
          onClose={() => {
            setOpen(false)
            trigger.current?.focus()
          }}
          select={(tag) => {
            onChange([...value, tag.id].sort((a, b) => a.localeCompare(b)))
          }}
        />
      )}
      {readError && <ReadError message={readError} retry={refresh} />}
      {error && <Alert severity="error">{error}</Alert>}
    </Panel>
  )
}
