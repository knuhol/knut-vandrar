import { useState } from 'react'
import Image from 'next/image'
import { Box, Paper, Stack, Typography } from '@mui/material'
import { CalendarDays, CircleCheck, CircleStop, Navigation } from 'lucide-react'

import { DraftBadge } from '../DraftBadge'
import { DirectoryGroup, DirectoryLink } from './DirectoryParts'
import { RelationLink, Relations } from './Relations'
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
const km = new Intl.NumberFormat('en', {
  style: 'unit',
  unit: 'kilometer',
  maximumFractionDigits: 2,
})

function Cover({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return null
  }
  return (
    <Box
      sx={{
        position: 'relative',
        width: 72,
        height: 56,
        flexShrink: 0,
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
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
  const metadata = [
    dateRange(item),
    item.distance_km == null ? '' : km.format(item.distance_km),
  ].filter(Boolean)
  return (
    <Paper
      component="li"
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1.8fr) minmax(0,1fr)' },
        alignItems: 'start',
        gap: 0.75,
        px: 1.25,
        py: 0.875,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center">
        {item.thumbnail_url && <Cover key={item.thumbnail_url} url={item.thumbnail_url} />}
        <Stack sx={{ minWidth: 0 }}>
          <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', flexWrap: 'wrap' }}>
            <DirectoryLink primary href={adminHref('hikes', item.id)}>
              {item.title || messages.entityList.untitled}
            </DirectoryLink>
            {item.published === false && <DraftBadge />}
            {status && (
              <Typography
                variant="body2"
                component="span"
                sx={{
                  display: 'inline-flex',
                  gap: 0.5,
                  alignItems: 'center',
                  color: adminColor('lifecycle', status),
                }}
              >
                <Box component={statusIcons[status]} size={15} aria-hidden />
                {messages.hikeWorkflow[status]}
              </Typography>
            )}
          </Stack>
          <Stack
            direction="row"
            useFlexGap
            sx={{ px: 0.75, alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
          >
            {location && (
              <Box sx={{ maxWidth: '100%' }}>
                <RelationLink link={location} />
              </Box>
            )}
            {metadata.length > 0 && (
              <Typography variant="body2" color="text.secondary">
                {metadata.join(messages.separator)}
              </Typography>
            )}
          </Stack>
        </Stack>
      </Stack>
      {tracks.length > 0 && <Relations links={tracks} byHike />}
    </Paper>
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
            <DirectoryGroup key={title} title={title} entity="hike">
              {groups.get(title)?.map((item) => (
                <HikeRow key={item.id} item={item} />
              ))}
            </DirectoryGroup>
          ),
      )}
    </>
  )
}
