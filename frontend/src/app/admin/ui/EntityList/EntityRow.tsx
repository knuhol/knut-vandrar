import { useId, useState } from 'react'
import Image from 'next/image'
import { Box, ListItemButton, Stack, Typography } from '@mui/material'
import { IconChevronRight } from '@tabler/icons-react'

import { DraftBadge } from '../DraftBadge'
import { entityListings, type AdminListItem, type EntityListingResource } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { imageUrl } from '@/api/images'

function previewUrl(url: string) {
  return imageUrl(url, true) + new URL(url, 'http://internal').search
}

function Thumbnail({ item, resource }: { item: AdminListItem; resource: EntityListingResource }) {
  const [failed, setFailed] = useState(false)
  const { icon: Icon, imageFit = 'cover' } = entityListings[resource]
  return (
    <Box
      aria-hidden="true"
      sx={(theme) => ({
        width: { xs: 'var(--admin-touch-target)', sm: theme.spacing(8) },
        height: 'var(--admin-touch-target)',
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        borderRadius: 1,
        overflow: 'hidden',
        bgcolor: 'divider',
        color: 'text.secondary',
        '& img': { objectFit: imageFit },
      })}
    >
      {item.thumbnail_url && !failed ? (
        <Image
          src={previewUrl(item.thumbnail_url)}
          alt=""
          fill
          unoptimized
          onError={() => {
            setFailed(true)
          }}
        />
      ) : (
        <Icon size="1.25em" stroke={1.5} />
      )}
    </Box>
  )
}

export function EntityRow({
  item,
  resource,
  disabled,
}: {
  item: AdminListItem
  resource: EntityListingResource
  disabled?: boolean
}) {
  const descriptionId = useId()
  const statusId = useId()
  const definition = entityListings[resource]
  const title = item.title?.trim() || messages.entityList.untitled
  const context = item.context && (definition.contextLabels?.[item.context] ?? item.context)
  const metadata = [
    context && context.toLowerCase() !== title.toLowerCase() ? context : '',
    ...(definition.metadata?.(item) ?? []),
  ].filter(Boolean)
  const status = item.status && definition.filter?.options[item.status]
  const hasStatus = Boolean(status) || item.published != null

  return (
    <Box component="li" sx={{ '& + li': { borderTop: 1, borderColor: 'divider' } }}>
      <ListItemButton
        component="a"
        href={disabled ? undefined : adminHref(resource, item.id)}
        disabled={disabled}
        aria-label={`${messages.edit} ${title}`}
        aria-describedby={
          [metadata.length > 0 ? descriptionId : '', hasStatus ? statusId : '']
            .filter(Boolean)
            .join(' ') || undefined
        }
        sx={{ gap: 1.5, py: 1, px: { xs: 1, sm: 1.5 } }}
      >
        <Thumbnail key={item.thumbnail_url} item={item} resource={resource} />
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) auto' },
            alignItems: 'center',
            columnGap: 2,
            rowGap: 0.5,
            minWidth: 0,
            flex: 1,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="subtitle2"
              title={title}
              sx={{
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }}
            >
              {title}
            </Typography>
            {metadata.length > 0 && (
              <Typography
                id={descriptionId}
                variant="body2"
                color="text.secondary"
                sx={{ overflowWrap: 'anywhere' }}
              >
                {metadata.join(messages.separator)}
              </Typography>
            )}
          </Box>
          {hasStatus && (
            <Stack
              id={statusId}
              direction="row"
              sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', justifyContent: { sm: 'end' } }}
            >
              {status && (
                <Typography
                  variant="body2"
                  color={definition.statusColor?.(item.status ?? '') ?? 'text.secondary'}
                >
                  {status}
                </Typography>
              )}
              {item.published === false && <DraftBadge />}
              {item.published === true && (
                <Typography variant="body2" color="text.secondary">
                  {messages.published}
                </Typography>
              )}
            </Stack>
          )}
        </Box>
        <Box aria-hidden="true" sx={{ display: 'flex', color: 'text.secondary' }}>
          <IconChevronRight size="1em" />
        </Box>
      </ListItemButton>
    </Box>
  )
}
