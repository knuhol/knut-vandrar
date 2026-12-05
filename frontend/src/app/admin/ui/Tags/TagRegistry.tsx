import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import { Layers, ListOrdered, Plus } from 'lucide-react'

import { EntityHeader } from '../EntityHeader'
import {
  DirectoryLink,
  DirectoryRow,
  DirectoryRows,
  EntityDirectoryPresentation,
} from '../EntityList/DirectoryParts'
import { SearchInput } from '../SearchInput'
import { PersistenceControls } from '../PersistenceControls'
import { TagOrderList } from './TagOrderList'
import { changedOrderIds } from './tagOrderChanges'
import { SupportedIcon } from '@/icons/SupportedIcon'
import {
  type TagRegistry as Registry,
  type RegistryItem,
  scopeLabel,
  tagApi,
  tagNameSearch,
} from '@/admin/tags'
import { adminHref } from '@/admin/routes'
import { adminColor } from '@/admin/palette'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const pageSize = 50
const columns = 'minmax(0, 3fr) minmax(6rem, 0.5fr) minmax(10rem, 1fr)'

export function TagRegistry({
  initial,
  reorder,
  onDirtyChange,
}: {
  initial: Registry
  reorder: boolean
  onDirtyChange: (dirty: boolean) => void
}) {
  const [registry, setRegistry] = useState(initial)
  const [order, setOrder] = useState(initial.order)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const changedIds = changedOrderIds(registry.order, order)
  const signature = changedIds.size > 0 ? order.map((item) => item.id).join(',') : ''
  useEffect(() => {
    onDirtyChange(Boolean(signature) || pending)
    return () => {
      onDirtyChange(false)
    }
  }, [onDirtyChange, pending, signature])
  const tagById = useMemo(() => new Map(registry.tags.map((tag) => [tag.id, tag])), [registry.tags])
  const groupById = useMemo(
    () => new Map(registry.groups.map((group) => [group.id, group])),
    [registry.groups],
  )
  const term = tagNameSearch(search)
  const nameSearch = (name: string) => tagNameSearch(name).includes(term)
  const matched = order.filter((item) => {
    const group = groupById.get(item.id)
    return group
      ? nameSearch(group.name) || group.members.some((tag) => nameSearch(tag.name))
      : nameSearch(tagById.get(item.id)?.name ?? '')
  })

  function row(item: RegistryItem, ordered = false) {
    const tag = tagById.get(item.id)
    const group = groupById.get(item.id)
    const name = group?.name ?? tag?.name ?? ''
    const href = group ? adminHref('tags', 'groups', item.id) : adminHref('tags', item.id)
    const icon = (
      <Box sx={{ color: adminColor('entity', 'tag'), display: 'flex' }}>
        {group ? <Layers size={20} /> : <SupportedIcon icon={tag?.icon ?? 'tag'} size={20} />}
      </Box>
    )
    const member =
      term && group && !nameSearch(group.name)
        ? group.members.find((entry) => nameSearch(entry.name))
        : null
    if (ordered) {
      return (
        <Stack direction="row" gap={1} alignItems="center">
          {icon}
          <Typography variant="listingName" noWrap title={name}>
            {name}
          </Typography>
        </Stack>
      )
    }
    return (
      <DirectoryRow key={item.id}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              sm: columns,
            },
            gap: { xs: 0, sm: 2 },
            alignItems: 'center',
          }}
        >
          <DirectoryLink
            primary
            leading={icon}
            chevron="row-end"
            href={href}
            metadata={member ? labels.matchesMember.replace('{name}', member.name) : undefined}
          >
            {name}
          </DirectoryLink>
          <Typography variant="listingMetadata" color="text.secondary">
            {group && pluralCount(group.members.length, labels.memberCount)}
          </Typography>
          <Typography variant="listingMetadata" color="text.secondary">
            {scopeLabel(group?.applies_to ?? tag?.applies_to ?? null)}
          </Typography>
        </Box>
      </DirectoryRow>
    )
  }

  const searchInput = (
    <SearchInput
      label={labels.searchRegistry}
      value={search}
      onChange={(next) => {
        setSearch(next)
        setLimit(pageSize)
      }}
    />
  )

  async function save() {
    if (!signature) {
      return
    }
    setPending(true)
    setFailure('')
    try {
      const next = await tagApi<Registry>('/order', 'PUT', { before: registry.order, order })
      setRegistry(next)
      setOrder(next.order)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : messages.saveFailed)
    } finally {
      setPending(false)
    }
  }

  return (
    <Stack gap={1.5}>
      <EntityHeader
        entity="tag"
        name={reorder ? labels.reorder : labels.title}
        actions={
          reorder ? undefined : (
            <>
              <Button variant="outlined" href={adminHref('tags', 'groups', 'new')}>
                {labels.newGroup}
              </Button>
              <Button
                variant="contained"
                startIcon={<Plus size={18} />}
                href={adminHref('tags', 'new')}
              >
                {labels.addTag}
              </Button>
            </>
          )
        }
        dirty={reorder && Boolean(signature)}
        compact
      />
      {!reorder && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          gap={1}
          flexWrap="wrap"
        >
          <Box sx={{ width: 'min(100%, 21.25rem)' }}>{searchInput}</Box>
          <Button
            variant="outlined"
            startIcon={<ListOrdered size={18} />}
            href={adminHref('tags', 'reorder')}
          >
            {labels.reorder}
          </Button>
        </Stack>
      )}
      {reorder ? (
        <>
          <TagOrderList
            query={term}
            items={order}
            changedIds={changedIds}
            busy={pending}
            search={searchInput}
            itemName={(item) => groupById.get(item.id)?.name ?? tagById.get(item.id)?.name ?? ''}
            matching={term ? matched.map((item) => item.id) : undefined}
            onChange={setOrder}
            render={(item) => row(item, true)}
            footer={(paging) => (
              <PersistenceControls
                signature={signature}
                automatic={false}
                pending={pending}
                action={labels.saveOrder}
                mobileAction={labels.saveOrder}
                secondaryActions={paging}
                onSave={save}
              />
            )}
          />
          {failure && <Alert severity="error">{failure}</Alert>}
        </>
      ) : (
        <>
          <Box
            sx={{
              display: { xs: 'none', sm: 'grid' },
              gridTemplateColumns: columns,
              gap: 2,
              px: 2,
            }}
          >
            {[labels.name, labels.members, labels.appliesTo].map((label) => (
              <Typography key={label} variant="listingMetadata" color="text.secondary">
                {label}
              </Typography>
            ))}
          </Box>
          <EntityDirectoryPresentation>
            <DirectoryRows>{matched.slice(0, limit).map((item) => row(item))}</DirectoryRows>
          </EntityDirectoryPresentation>
          {matched.length === 0 && <Typography role="status">{labels.noMatches}</Typography>}
          {matched.length > limit && (
            <Button
              onClick={() => {
                setLimit((count) => count + pageSize)
              }}
            >
              {labels.more}
            </Button>
          )}
        </>
      )}
    </Stack>
  )
}
