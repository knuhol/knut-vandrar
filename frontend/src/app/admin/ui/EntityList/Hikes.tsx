import { useState } from 'react'
import Image from 'next/image'
import { Box, Stack, Typography } from '@mui/material'
import { CalendarDays, CircleCheck, CircleStop, ImageIcon, Navigation } from 'lucide-react'

import { DraftBadge } from '../DraftBadge'
import { DirectoryGroup, DirectoryLink, DirectoryRow } from './DirectoryParts'
import { HikeTracks, RelationshipPanel } from './Relations'
import type { AdminListItem } from '@/admin/listings'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'
import { imageUrl } from '@/api/images'

const statusIcons = {
  planned: CalendarDays,
  ongoing: Navigation,
  completed: CircleCheck,
  aborted: CircleStop,
}
type Lifecycle = keyof typeof statusIcons
const statusLabels = (Object.keys(statusIcons) as Lifecycle[])
  .map((status) => messages.hikeWorkflow[status])
  .join('\n')

function LifecycleStatus({ status }: { status?: Lifecycle }) {
  return (
    <Typography
      component="span"
      variant="listingMetadata"
      sx={{
        display: 'inline-grid',
        gridTemplateColumns: '15px max-content',
        alignItems: 'center',
        columnGap: 0.5,
        color: status && adminColor('lifecycle', status),
      }}
    >
      {status && (
        <Box component={statusIcons[status]} size={15} aria-hidden sx={{ gridArea: '1 / 1' }} />
      )}
      {/* Measure every supported label in the rendered font without adding height or accessible text. */}
      <Box
        component="span"
        aria-hidden
        data-labels={statusLabels}
        sx={{
          gridArea: '1 / 2',
          height: 0,
          overflow: 'hidden',
          whiteSpace: 'pre',
          '&::after': { content: 'attr(data-labels)' },
        }}
      />
      {status && (
        <Box component="span" sx={{ gridArea: '1 / 2' }}>
          {messages.hikeWorkflow[status]}
        </Box>
      )}
    </Typography>
  )
}

function Cover({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <Box
      sx={{
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        bgcolor: 'action.hover',
        color: 'text.disabled',
        width: 72,
        height: 56,
        flexShrink: 0,
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      {url && !failed ? (
        <Image
          alt=""
          fill
          unoptimized
          src={imageUrl(url, true) + new URL(url, 'http://internal').search}
          style={{ objectFit: 'cover' }}
          onError={() => {
            setFailed(true)
          }}
        />
      ) : (
        <ImageIcon size={20} aria-hidden />
      )}
    </Box>
  )
}

function dateRange(item: AdminListItem) {
  const format = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeZone: item.time_zone || 'UTC',
  })
  if (!item.start_at) {
    return item.end_at ? format.format(new Date(item.end_at)) : ''
  }
  const start = new Date(item.start_at)
  const end = item.end_at && new Date(item.end_at)
  return end && end >= start ? format.formatRange(start, end) : format.format(start)
}

function HikeRow({ item }: { item: AdminListItem }) {
  const status =
    item.status && Object.hasOwn(statusIcons, item.status)
      ? (item.status as keyof typeof statusIcons)
      : undefined
  const location = item.relations.find((link) => link.role === 'location')
  const tracks = item.relations.filter((link) => link.entity === 'trackCollection')
  return (
    <DirectoryRow relationshipColumns>
      <Stack direction="row" spacing={1} alignItems="center">
        <Cover key={item.thumbnail_url ?? ''} url={item.thumbnail_url} />
        <Stack sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" alignItems="center" spacing={0.5}>
            {item.published === false && <DraftBadge />}
            <DirectoryLink primary href={adminHref('hikes', item.id)}>
              {item.title || messages.entityList.untitled}
            </DirectoryLink>
          </Stack>
          <Box sx={{ containerType: 'inline-size', containerName: 'hike-metadata', px: 0.75 }}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'max-content minmax(0, 1fr)',
                alignItems: 'start',
                typography: 'listingMetadata',
                color: 'text.secondary',
                columnGap: 1.5,
                rowGap: 0.25,
                '@container hike-metadata (max-width: 14rem)': {
                  gridTemplateColumns: 'minmax(0, 1fr)',
                },
              }}
            >
              <LifecycleStatus status={status} />
              <span>{dateRange(item)}</span>
            </Box>
          </Box>
        </Stack>
      </Stack>
      {location && <RelationshipPanel links={[location]} />}
      {tracks.length > 0 && <HikeTracks links={tracks} />}
    </DirectoryRow>
  )
}

export function Hikes({ items }: { items: AdminListItem[] }) {
  const groups = new Map<string, AdminListItem[]>()
  const labels = messages.directories
  for (const item of items) {
    let group = labels.undated
    if (item.status === 'ongoing') {
      group = messages.hikeWorkflow.ongoing
    } else if (item.status === 'planned') {
      group = labels.upcoming
    } else if (item.start_at) {
      group = new Intl.DateTimeFormat('en', {
        year: 'numeric',
        timeZone: item.time_zone || 'UTC',
      }).format(new Date(item.start_at))
    }
    const rows = groups.get(group) ?? []
    rows.push(item)
    groups.set(group, rows)
  }
  const years = [...groups.keys()]
    .filter((k) => /^\d+$/.test(k))
    .sort((a, b) => Number(b) - Number(a))
  return (
    <>
      {[messages.hikeWorkflow.ongoing, labels.upcoming, ...years, labels.undated].map(
        (title) =>
          groups.has(title) && (
            <DirectoryGroup key={title} title={title}>
              {groups.get(title)?.map((item) => (
                <HikeRow key={item.id} item={item} />
              ))}
            </DirectoryGroup>
          ),
      )}
    </>
  )
}
