import { Paper, Stack, Typography } from '@mui/material'

import { DirectoryGroup, DirectoryLink } from './DirectoryParts'
import { Relations } from './Relations'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

export function CollectionDirectory({ items }: { items: AdminListItem[] }) {
  const labels = messages.trackCollections
  return (
    <>
      {(['trail', 'hike', 'unattached'] as const).map((category) => {
        const rows = items.filter((item) => item.status === category)
        if (rows.length === 0) {
          return null
        }
        return (
          <DirectoryGroup
            key={category}
            title={
              category === 'unattached'
                ? messages.directories.unassigned
                : labels.categories[category]
            }
            entity="trackCollection"
          >
            {rows.map((item) => (
              <Paper
                component="li"
                key={item.id}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: {
                    xs: '1fr',
                    md:
                      category === 'trail'
                        ? 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.2fr)'
                        : 'minmax(0,1fr) minmax(0,2.2fr)',
                  },
                  gap: 0.75,
                  alignItems: 'start',
                  px: 1.25,
                  py: 0.75,
                }}
              >
                <Stack alignItems="start">
                  <DirectoryLink primary href={adminHref('track-collections', item.id)}>
                    {item.title || messages.entityList.untitled}
                  </DirectoryLink>
                  {(item.direction === 'forward' || item.direction === 'backward') && (
                    <Typography variant="body2" color="text.secondary" sx={{ px: 0.75 }}>
                      {labels[item.direction]}
                    </Typography>
                  )}
                </Stack>
                {category === 'trail' && (
                  <Relations links={item.relations.filter((link) => link.entity !== 'hike')} />
                )}
                <Relations links={item.relations.filter((link) => link.entity === 'hike')} />
              </Paper>
            ))}
          </DirectoryGroup>
        )
      })}
    </>
  )
}
