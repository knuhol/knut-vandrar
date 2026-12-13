import { useCallback } from 'react'
import { Stack, Typography } from '@mui/material'

import { RelationshipDisclosure } from '../../EntityList/Relations/Relations'
import { RelationLink } from '../../EntityList/RelationshipLink'
import {
  RelationshipCollection,
  type RelationshipPageRequest,
} from '../../EntityList/RelationshipCollection/RelationshipCollection'
import { useInitialAdminRead } from '../../AdminPage/AdminPage'
import { useEditorRead } from '../../useEditorRead'
import { ReadError } from '../../ReadError'
import styles from './TagUsage.module.scss'
import { tagApi, type TagEntity, type TagUsage, type TagUsageSummary } from '@/admin/tags'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

type UsagePage = { items: TagUsage[]; total: number }

export function usageLink(item: TagUsage) {
  return { ...item, entity: item.entity === 'hiking_area' ? 'hikingArea' : item.entity } as const
}

function UsagePageLinks({
  path,
  entity,
  count,
}: {
  path: string
  entity: TagEntity
  count: number
}) {
  const load = useCallback(
    async (page: RelationshipPageRequest, signal: AbortSignal) => {
      const params = new URLSearchParams({
        entity,
        query: page.query,
        offset: String(page.offset),
        limit: String(page.limit),
      })
      const result = await tagApi<UsagePage>(`${path}/usage?${params}`, 'GET', undefined, signal)

      return { ...result, items: result.items.map((item) => usageLink(item)) }
    },
    [entity, path],
  )
  return <RelationshipCollection count={count} load={load} />
}

export function TagRelationships({
  path,
  name,
  summaries,
  totals = false,
}: {
  path: string
  name: string
  summaries: TagUsageSummary[]
  totals?: boolean
}) {
  if (summaries.length === 0) {
    return null
  }
  return (
    <Stack className={styles.usage}>
      {totals && (
        <Typography variant="listingMetadata" color="text.secondary">
          {pluralCount(
            summaries.reduce((total, entry) => total + entry.count, 0),
            messages.tags.usageCount,
          )}
        </Typography>
      )}
      <Stack
        className={styles.relationships}
        direction="row"
        role="group"
        aria-label={messages.editor.linkedEntities}
      >
        {summaries.map((summary) => {
          const link = usageLink(summary.first)
          return (
            <RelationshipDisclosure
              key={summary.entity}
              owner={name}
              entity={link.entity}
              count={summary.count}
              padded
              single={<RelationLink link={link} />}
            >
              <UsagePageLinks path={path} entity={summary.entity} count={summary.count} />
            </RelationshipDisclosure>
          )
        })}
      </Stack>
    </Stack>
  )
}

export function TagUsageLinks({
  path,
  name,
  count,
}: {
  path: string
  name: string
  count: number
}) {
  const read = useCallback(
    (signal: AbortSignal) =>
      tagApi<TagUsageSummary[]>(path + '/usage-summary', 'GET', undefined, signal),
    [path],
  )
  const { data, error, refresh } = useEditorRead(count ? read : undefined)
  useInitialAdminRead({ pending: Boolean(count) && !data && !error, error, retry: refresh })
  if (error) {
    return <ReadError message={error} retry={refresh} />
  }

  return <TagRelationships path={path} name={name} summaries={data ?? []} />
}
