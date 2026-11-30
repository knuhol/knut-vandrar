import { Box, Paper, Stack, Typography } from '@mui/material'

import { DirectoryLink } from './DirectoryParts'
import { RelationLink } from './Relations'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'

const names = new Intl.DisplayNames(['en'], { type: 'region' })

export function Regions({ items }: { items: AdminListItem[] }) {
  return (
    <>
      {items.map((region) => {
        const members = region.relations.filter((link) => !link.parent_id)
        const hikes = Map.groupBy(region.relations, (link) => link.parent_id)
        return (
          <Stack key={region.id} component="section" spacing={0.75}>
            <Box component="h2" sx={{ m: 0 }}>
              <DirectoryLink primary entity="region" href={adminHref('regions', region.id)}>
                {region.title || messages.entityList.untitled}
              </DirectoryLink>
            </Box>
            {members.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                {messages.directories.noMembers}
              </Typography>
            )}
            {members.map((location) => (
              <Paper
                key={location.id}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'minmax(0,1fr) minmax(0,1.4fr)' },
                  gap: 1,
                  p: 1,
                }}
              >
                <Stack>
                  <RelationLink link={location} />
                  <Typography variant="body2" color="text.secondary" sx={{ px: 0.75 }}>
                    {[
                      location.entity === 'trail'
                        ? messages.entityList.trail
                        : messages.entityList.area,
                      location.countries.map((code) => names.of(code)).join(', '),
                    ]
                      .filter(Boolean)
                      .join(messages.separator)}
                  </Typography>
                </Stack>
                <Stack spacing={0.5}>
                  {hikes.get(location.id)?.map((hike) => (
                    <RelationLink key={hike.id} link={hike} />
                  ))}
                </Stack>
              </Paper>
            ))}
          </Stack>
        )
      })}
    </>
  )
}
