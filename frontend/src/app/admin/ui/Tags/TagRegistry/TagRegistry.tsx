import { useEffect, useMemo, useState } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { IconStack2, IconListNumbers, IconPlus } from '@tabler/icons-react'

import { EntityHeader } from '../../EntityHeader/EntityHeader'
import { useInitialAdminRead } from '../../AdminPage/AdminPage'
import { ReadError } from '../../ReadError'
import {
  DirectoryLink,
  DirectoryRow,
  DirectoryRows,
  EntityDirectoryPresentation,
  EntityIcon,
} from '../../EntityList/DirectoryParts/DirectoryParts'
import { AppliedOptions, ListFilter } from '../../EntityList/ListOptions/ListOptions'
import { SearchInput } from '../../SearchInput'
import { OrderedTable } from '../../OrderedTable/OrderedTable'
import { useTagPages } from '../useTagPages'
import styles from './TagRegistry.module.scss'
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
import { pluralCount } from '@/admin/plural'
import { entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const PAGE_SIZE = 50
const emptyRegistry: Registry = { order: [], tags: [], groups: [] }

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
  const [search, setSearch] = useState('')
  const [applicability, setApplicability] = useState<TagEntity | ''>('')
  const [orderDirty, setOrderDirty] = useState(false)
  useEffect(() => {
    onDirtyChange(orderDirty)
    return () => {
      onDirtyChange(false)
    }
  }, [onDirtyChange, orderDirty])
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
  const matchItem = term
    ? (item: RegistryItem) => {
        const name = groupById.get(item.id)?.name ?? tagById.get(item.id)?.name ?? ''
        return (
          nameSearch(name) || Boolean(tagsByGroup.get(item.id)?.some((tag) => nameSearch(tag.name)))
        )
      }
    : undefined
  const listingSearch = new URLSearchParams({
    query: search,
    ...(applicability ? { entity: applicability } : {}),
  })
  const listing = useTagPages<RegistryListingRow>(
    '/listing',
    String(listingSearch),
    !reorder,
    PAGE_SIZE,
  )
  useInitialAdminRead({ pending: listing.pending, error: listing.error, retry: listing.retry })

  function icon(item: { kind: RegistryItem['kind']; icon?: string | null }) {
    return (
      <Box className={styles.tagIcon}>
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
      <Stack className={styles.identity} direction="row">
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
        <Box className={styles.row}>
          <DirectoryLink
            primary
            leading={icon(item)}
            chevron="row-end"
            href={href}
            metadata={member ? labels.matchesMember.replace('{name}', member) : undefined}
          >
            {item.name || labels.missingName}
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

  async function save(before: RegistryItem[], order: RegistryItem[]) {
    setRegistry(await tagApi<Registry>('/order', 'PUT', { before, order }))
  }

  return (
    <Stack className={styles.registry}>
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
        dirty={reorder && orderDirty}
        compact
      />
      {!reorder && (
        <Stack className={styles.toolbar} direction="row">
          <Stack direction="row" className={styles.filters}>
            <Box className={styles.search}>{searchInput}</Box>
            <Box className={styles.filter}>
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
        <OrderedTable
          query={term}
          items={registry.order}
          search={searchInput}
          itemName={(item) => groupById.get(item.id)?.name ?? tagById.get(item.id)?.name ?? ''}
          matchItem={matchItem}
          render={orderRow}
          manual={{ onSave: save, onDirtyChange: setOrderDirty }}
        />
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
          <Box className={styles.headings}>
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
