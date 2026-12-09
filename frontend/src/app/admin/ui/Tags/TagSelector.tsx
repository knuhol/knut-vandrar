import { useCallback, useContext, useId, useRef, useState } from 'react'
import { Alert, Box, Button, IconButton, Stack, Typography } from '@mui/material'
import { IconTag, IconX } from '@tabler/icons-react'

import { useInitialAdminRead } from '../AdminPage'
import { EditorSectionOpen } from '../EditorSection'
import { FieldHelp } from '../FieldHelp'
import { Panel } from '../EditorPanels'
import { SearchInput } from '../SearchInput'
import { useEditorRead } from '../useEditorRead'
import { ReadError } from '../ReadError'
import { RelationshipPanel } from '../EntityList/Relations'
import { usageLink } from './TagUsage'
import { useTagPages } from './useTagPages'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import {
  adminColor,
  adminControlOutline,
  adminOverlaySurface,
  adminTranslucentRow,
} from '@/admin/palette'
import { pluralCount } from '@/admin/plural'
import {
  tagApi,
  tagNameSearch,
  type TagOption,
  type TagSummary,
  type TagEntity,
  type TagUsage,
} from '@/admin/tags'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const tagColor = adminColor('entity', 'tag')

export type TagChoice = {
  tag: TagOption
  action: 'add' | 'move' | 'assigned' | 'unavailable'
  reason?: string
  affected?: TagUsage[]
  pending?: boolean
}

export function useTagOptions(query: string, active: boolean, entity?: TagEntity) {
  const search = new URLSearchParams({
    query: query.trim(),
    ...(entity ? { entity } : { membership: 'true' }),
  })
  return useTagPages<TagOption>(
    '/options',
    String(search),
    active && tagNameSearch(query).length >= 3,
    20,
  )
}

export function TagSelector({
  choices,
  select,
  onClose,
  query,
  onQueryChange,
  options,
  membership = false,
}: {
  choices: TagChoice[]
  select: (tag: TagOption) => void
  onClose: () => void
  query: string
  onQueryChange: (query: string) => void
  options: ReturnType<typeof useTagOptions>
  membership?: boolean
}) {
  const id = useId()
  const [failure, setFailure] = useState('')
  const page = choices
  const status =
    tagNameSearch(query).length < 3
      ? labels.searchMinimum
      : options.pending
        ? messages.loading
        : page.some(({ pending }) => pending)
          ? labels.checkingMembership
          : page.length === 0 && !options.error
            ? labels.noMatches
            : null
  const conflicts = new Map<string, TagUsage[]>()
  for (const { reason, affected, pending } of page) {
    if (reason && !pending) {
      conflicts.set(reason, [...(conflicts.get(reason) ?? []), ...(affected ?? [])])
    }
  }

  function changeQuery(next: string) {
    setFailure('')
    options.reset()
    onQueryChange(next)
  }

  function choose(tag: TagOption) {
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
                  <AdminSupportedIcon icon={tag.icon} size={18} />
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
                      pluralCount(tag.usage_count ?? 0, labels.usageCount),
                    ].join(' · ')}
                    sx={{
                      gridColumn: '2',
                      gridRow: 2,
                      '@container (min-width: 24rem)': { gridColumn: 'auto', gridRow: 'auto' },
                    }}
                  >
                    {tag.group_name ?? labels.standalone} ·{' '}
                    {pluralCount(tag.usage_count ?? 0, labels.usageCount)}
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
      {options.error && <ReadError message={options.error} retry={options.retry} />}
      {options.more && <Button onClick={options.more}>{labels.more}</Button>}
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
  const errorId = useId()
  const [query, setQuery] = useState('')
  const [staged, setStaged] = useState<Partial<Record<string, TagSummary>>>({})
  const ids = value.filter((id) => !staged[id]).join(',')
  const lookup = useCallback(
    (signal: AbortSignal) =>
      tagApi<TagSummary[]>('/lookup', 'POST', { ids: ids.split(',') }, signal),
    [ids],
  )
  const { data, error: readError, refresh } = useEditorRead(ids ? lookup : undefined)
  const openSection = useContext(EditorSectionOpen)
  useInitialAdminRead({
    pending: openSection && Boolean(ids) && !data && !readError,
    error: openSection && Boolean(ids) && readError,
    retry: refresh,
  })
  const tags = new Map((data ?? []).map((tag) => [tag.id, tag]))
  const assigned = value.flatMap((id) => tags.get(id) ?? staged[id] ?? [])
  const missing = data ? value.filter((id) => !tags.has(id) && !staged[id]) : []
  const byGroup = new Map(assigned.filter((tag) => tag.group_id).map((tag) => [tag.group_id, tag]))
  const options = useTagOptions(query, open, entity)
  const choices = options.items.map<TagChoice>((tag) => {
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
      icon={IconTag}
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
                  <AdminSupportedIcon icon={tag.icon} size={16} />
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
                  <IconX size={14} />
                </IconButton>
              </Stack>
            ),
          )}
        </Stack>
      )}
      <Button
        ref={trigger}
        variant="outlined"
        color={error ? 'error' : 'primary'}
        sx={{ alignSelf: 'flex-start' }}
        aria-expanded={open}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        onClick={() => {
          if (open) {
            options.reset()
            setQuery('')
          }
          setOpen(!open)
        }}
      >
        {labels.addTags}
      </Button>
      {open && (
        <TagSelector
          choices={choices}
          query={query}
          onQueryChange={setQuery}
          options={options}
          onClose={() => {
            setOpen(false)
            trigger.current?.focus()
          }}
          select={(tag) => {
            setStaged((current) => ({ ...current, [tag.id]: tag }))
            onChange([...value, tag.id].sort((a, b) => a.localeCompare(b)))
          }}
        />
      )}
      {readError && <ReadError message={readError} retry={refresh} />}
      {error && (
        <FieldHelp id={errorId} error>
          {error}
        </FieldHelp>
      )}
    </Panel>
  )
}
