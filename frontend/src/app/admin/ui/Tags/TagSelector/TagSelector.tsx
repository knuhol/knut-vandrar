import { useCallback, useContext, useId, useRef, useState } from 'react'
import { Alert, Box, Button, IconButton, Stack, Typography } from '@mui/material'
import { IconTag, IconX } from '@tabler/icons-react'

import { useInitialAdminRead } from '../../AdminPage/AdminPage'
import { EditorSectionOpen } from '../../EditorSection/EditorSection'
import { FieldHelp } from '../../FieldHelp/FieldHelp'
import { Panel } from '../../EditorPanels/EditorPanels'
import { SearchInput } from '../../SearchInput'
import { useEditorRead } from '../../useEditorRead'
import { ReadError } from '../../ReadError'
import { RelationshipPanel } from '../../EntityList/Relations/Relations'
import { usageLink } from '../TagUsage/TagUsage'
import { useTagPages } from '../useTagPages'
import styles from './TagSelector.module.scss'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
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

  let status
  if (tagNameSearch(query).length < 3) {
    status = labels.searchMinimum
  } else if (options.pending) {
    status = messages.loading
  } else if (page.some(({ pending }) => pending)) {
    status = labels.checkingMembership
  } else if (page.length === 0 && !options.error) {
    status = labels.noMatches
  } else {
    status = null
  }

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
    <Stack className={styles.results} data-membership={membership || undefined}>
      <SearchInput label={labels.search} value={query} onChange={changeQuery} />
      {failure && <Alert severity="error">{failure}</Alert>}
      {page.length > 0 && (
        <Stack component="ul" className={styles.list}>
          {page.map(({ tag, action, reason, pending }) => {
            const description =
              reason && !pending ? id + String([...conflicts.keys()].indexOf(reason)) : undefined
            return (
              <Box component="li" key={tag.id} className={styles.option}>
                <Box className={styles.icon}>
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
                    className={styles.description}
                  >
                    {tag.group_name ?? labels.standalone} ·{' '}
                    {pluralCount(tag.usage_count ?? 0, labels.usageCount)}
                  </Typography>
                )}
                {action === 'assigned' ? (
                  <Typography
                    variant="listingMetadata"
                    color="text.secondary"
                    className={styles.assigned}
                  >
                    {labels.alreadyAssigned}
                  </Typography>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    className={styles.choose}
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
        className={status ? undefined : styles.hiddenStatus}
      >
        {status}
      </Typography>
      {[...conflicts].map(([reason, affected], index) => {
        const byId = new Map(affected.map((entry) => [entry.id, usageLink(entry)]))
        const links = [...Map.groupBy(byId.values(), ({ entity }) => entity).values()]

        return (
          <Stack className={styles.unavailable} key={reason}>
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
          reason: labels.removeFirst.replace('{name}', conflict.name || labels.missingName),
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
        <Stack className={styles.selections} direction="row">
          {[...assigned, ...missing.map((id) => ({ id, name: labels.deleted, icon: 'tag' }))].map(
            (tag) => (
              <Stack key={tag.id} direction="row" className={styles.selection}>
                <Box component="span" className={styles.selectionIcon}>
                  <AdminSupportedIcon icon={tag.icon} size={16} />
                </Box>
                <Typography variant="body2" className={styles.name}>
                  {tag.name || labels.missingName}
                </Typography>
                <IconButton
                  size="small"
                  aria-label={labels.removeAssignment.replace(
                    '{name}',
                    tag.name || labels.missingName,
                  )}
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
        className={styles.add}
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
