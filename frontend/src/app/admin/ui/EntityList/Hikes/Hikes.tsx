import { useState } from 'react'
import Image from 'next/image'
import { Box, Stack, Typography } from '@mui/material'
import { IconPhoto } from '@tabler/icons-react'

import { DraftBadge } from '../../DraftBadge/DraftBadge'
import { LifecycleStatus } from '../../LifecycleStatus/LifecycleStatus'
import {
  DirectoryGroup,
  DirectoryLink,
  DirectoryRelationship,
  DirectoryRow,
} from '../DirectoryParts/DirectoryParts'
import { HikeTracks, RelationshipPanel } from '../Relations/Relations'
import styles from './Hikes.module.scss'
import { groupHikes, type AdminListItem, type ListingOptions } from '@/admin/listings'
import { editorDirectoryHref } from '@/admin/editorNavigation'
import messages from '@/admin/messages/en.json'
import { imageUrl } from '@/api/images'

function Cover({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <Box className={styles.thumbnail}>
      {url && !failed ? (
        <Image
          alt=""
          fill
          unoptimized
          src={imageUrl(url, true)}
          className={styles.image}
          onError={() => {
            setFailed(true)
          }}
        />
      ) : (
        <IconPhoto size={20} aria-hidden />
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

export function HikeRelationships({ item }: { item: AdminListItem }) {
  const location = item.relations.find((link) => link.role === 'location')
  const tracks = item.relations.filter((link) => link.entity === 'trackCollection')

  return (
    <>
      {location && (
        <DirectoryRelationship column="first">
          <RelationshipPanel links={[location]} />
        </DirectoryRelationship>
      )}
      {tracks.length > 0 && (
        <DirectoryRelationship column="second">
          <HikeTracks links={tracks} />
        </DirectoryRelationship>
      )}
    </>
  )
}

function HikeRow({ item, href }: { item: AdminListItem; href: string }) {
  return (
    <DirectoryRow relationshipColumns>
      <Stack direction="row" spacing={1} className={styles.record}>
        <Cover key={item.thumbnail_url ?? ''} url={item.thumbnail_url} />
        <Stack className={styles.identity}>
          <Stack direction="row" className={styles.heading} spacing={0.5}>
            {item.published === false && <DraftBadge />}
            <DirectoryLink primary href={href}>
              {item.title || messages.entityList.untitled}
            </DirectoryLink>
          </Stack>
          <Box className={styles.metadataContainer}>
            <Typography component="div" variant="listingMetadata" className={styles.metadata}>
              <LifecycleStatus status={item.status} />
              <span>{dateRange(item)}</span>
            </Typography>
          </Box>
        </Stack>
      </Stack>
      <HikeRelationships item={item} />
    </DirectoryRow>
  )
}

export function Hikes({ items, options }: { items: AdminListItem[]; options: ListingOptions }) {
  return (
    <>
      {groupHikes(items).map(({ title, rows }) => (
        <DirectoryGroup key={title} title={title}>
          {rows.map((item) => (
            <HikeRow
              key={item.id}
              item={item}
              href={editorDirectoryHref('hikes', item.id, options)}
            />
          ))}
        </DirectoryGroup>
      ))}
    </>
  )
}
