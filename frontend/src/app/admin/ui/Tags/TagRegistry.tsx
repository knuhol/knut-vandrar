import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import { IconStack2, IconListNumbers, IconPlus } from '@tabler/icons-react'

import { EntityHeader } from '../EntityHeader'
import { useInitialAdminRead } from '../AdminPage'
import { ReadError } from '../ReadError'
import {
  DirectoryLink,
  DirectoryRow,
  DirectoryRows,
  EntityDirectoryPresentation,
  EntityIcon,
} from '../EntityList/DirectoryParts'
import { AppliedOptions, ListFilter } from '../EntityList/ListOptions'
import { formInputWidth } from '../adminFormLayout'
import { SearchInput } from '../SearchInput'
import { PersistenceControls } from '../PersistenceControls'
import { useTagPages } from './useTagPages'
import { TagOrderList } from './TagOrderList'
import { changedOrderIds } from './tagOrderChanges'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import {
  type TagRegistry as Registry,
  type RegistryItem,
  type RegistryListingRow,
  type TagEntity,
  scopeLabel,
  tagApi,
  tagTypes,
  tagNameSearch,
} from '@/admin/tags'
import { adminHref } from '@/admin/routes'
import { adminColor } from '@/admin/palette'
import { pluralCount } from '@/admin/plural'
import { entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const pageSize = 50
const emptyRegistry: Registry = { order: [], tags: [], groups: [] }
const columns = 'minmax(0, 3fr) minmax(6rem, 0.5fr) minmax(10rem, 1fr)'
const searchWidth = '21.25rem'
const filterWidth = formInputWidth('standard')

const applicabilityOptions = [
  { value: '' as const, label: labels.allEntityTypes },
  ...tagTypes.map((value) => ({
    value,
    label: labels.types[value],
    icon: <EntityIcon entity={value === 'hiking_area' ? 'hikingArea' : value} />,
  })),
]

export function TagRegistry({
  initial,
  onDirtyChange,
}: {
  initial?: Registry
  onDirtyChange: (dirty: boolean) => void
}) {
  const reorder = Boolean(initial)
  const [registry, setRegistry] = useState(initial ?? emptyRegistry)
  const [order, setOrder] = useState(registry.order)
  const [search, setSearch] = useState('')
  const [applicability, setApplicability] = useState<TagEntity | ''>('')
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
  const tagsByGroup = useMemo(
    () => Map.groupBy(registry.tags, (tag) => tag.group_id),
    [registry.tags],
  )
  const term = tagNameSearch(search)
  const nameSearch = (name: string) => tagNameSearch(name).includes(term)
  const matched = term
    ? order.filter((item) => {
        const name = groupById.get(item.id)?.name ?? tagById.get(item.id)?.name ?? ''
        return nameSearch(name) || tagsByGroup.get(item.id)?.some((tag) => nameSearch(tag.name))
      })
    : order
  const listingSearch = new URLSearchParams({
    query: search,
    ...(applicability ? { entity: applicability } : {}),
  })
  const listing = useTagPages<RegistryListingRow>(
    '/listing',
    String(listingSearch),
    !reorder,
    pageSize,
  )
  useInitialAdminRead({ pending: listing.pending, error: listing.error, retry: listing.retry })

  function icon(item: { kind: RegistryItem['kind']; icon?: string | null }) {
    return (
      <Box sx={{ color: adminColor('entity', 'tag'), display: 'flex' }}>
        {item.kind === 'group' ? (
          <IconStack2 size={20} />
        ) : (
          <AdminSupportedIcon icon={item.icon ?? 'tag'} size={20} />
        )}
      </Box>
    )
  }

  function orderRow(item: RegistryItem) {
    const tag = tagById.get(item.id)
    const name = groupById.get(item.id)?.name ?? tag?.name ?? ''
    return (
      <Stack direction="row" gap={1} alignItems="center">
        {icon({ ...item, icon: tag?.icon })}
        <Typography variant="listingName" noWrap title={name}>
          {name}
        </Typography>
      </Stack>
    )
  }

  function row(item: RegistryListingRow) {
    const group = item.kind === 'group'
    const href = group ? adminHref('tags', 'groups', item.id) : adminHref('tags', item.id)
    const member = term && !nameSearch(item.name) ? item.matching_member : null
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
            leading={icon(item)}
            chevron="row-end"
            href={href}
            metadata={member ? labels.matchesMember.replace('{name}', member) : undefined}
          >
            {item.name}
          </DirectoryLink>
          <Typography variant="listingMetadata" color="text.secondary">
            {group && pluralCount(item.member_count, labels.memberCount)}
          </Typography>
          <Typography variant="listingMetadata" color="text.secondary">
            {scopeLabel(item.applies_to ?? null)}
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
        listing.reset()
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
                startIcon={<IconPlus size={18} />}
                href={adminHref('tags', 'new')}
              >
                {entityActionLabel('create', 'tag')}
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
          alignItems="flex-end"
          justifyContent="space-between"
          gap={1}
          flexWrap="wrap"
        >
          <Stack
            direction="row"
            alignItems="flex-end"
            flexWrap="wrap"
            gap={1}
            minWidth={0}
            sx={(theme) => ({
              flex: `1 1 calc(${searchWidth} + ${filterWidth} + ${theme.spacing(1)})`,
            })}
          >
            <Box sx={{ width: `min(100%, ${searchWidth})` }}>{searchInput}</Box>
            <Box sx={{ width: `min(100%, ${filterWidth})` }}>
              <ListFilter
                label={labels.applicabilityFilter}
                value={applicability}
                options={applicabilityOptions}
                onChange={(next) => {
                  setApplicability(next)
                  listing.reset()
                }}
              />
            </Box>
          </Stack>
          <Box>
            <Button
              variant="outlined"
              startIcon={<IconListNumbers size={18} />}
              href={adminHref('tags', 'reorder')}
            >
              {labels.reorder}
            </Button>
          </Box>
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
            render={orderRow}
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
          {applicability && (
            <AppliedOptions
              options={{
                active: [labels.types[applicability], search.trim()]
                  .filter(Boolean)
                  .join(messages.separator),
                reset: () => {
                  setApplicability('')
                  setSearch('')
                  listing.reset()
                },
              }}
              total={listing.total ?? listing.items.length}
            />
          )}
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
            <DirectoryRows>{listing.items.map((item) => row(item))}</DirectoryRows>
          </EntityDirectoryPresentation>
          {listing.error && <ReadError message={listing.error} retry={listing.retry} />}
          {listing.pending && <Typography role="status">{messages.loading}</Typography>}
          {listing.total === 0 && <Typography role="status">{labels.noMatches}</Typography>}
          {listing.more && <Button onClick={listing.more}>{labels.more}</Button>}
        </>
      )}
    </Stack>
  )
}
