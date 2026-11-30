import { Stack, Typography } from '@mui/material'

import { DirectoryLink } from './DirectoryParts'
import { entityResources, entityTint } from '@/admin/entities'
import type { Relation } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'

export function RelationLink({ link }: { link: Relation }) {
  return (
    <DirectoryLink entity={link.entity} href={adminHref(entityResources[link.entity], link.id)}>
      {link.name || messages.entityList.untitled}
    </DirectoryLink>
  )
}

export function Relations({ links, byHike = false }: { links: Relation[]; byHike?: boolean }) {
  // A single destination can have multiple roles. Label each role without
  // making the editor tab through the same link several times.
  const groups = new Map<string, { link: Relation; roles: string[] }>()
  for (const link of links) {
    const labels = messages.directories
    const role = {
      location: '',
      member: '',
      owner: labels.owner,
      owned: labels.owned,
      selected: byHike ? labels.selected : labels.selectedBy,
      stages: labels.stages,
    }[link.role]
    const entry = groups.get(link.id) ?? { link, roles: [] }
    if (role) {
      entry.roles.push(role)
    }
    groups.set(link.id, entry)
  }
  return (
    <Stack spacing={0.5}>
      {Array.from(groups.values(), ({ link, roles }) => (
        <Stack
          key={link.id}
          spacing={0.125}
          sx={{
            bgcolor: entityTint(link.entity),
            borderInlineStart: `2px solid ${adminColor('entity', link.entity)}`,
            borderRadius: 1,
            px: 0.5,
            py: 0.25,
          }}
        >
          {roles.length > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 0.75 }}>
              {roles.join(messages.separator)}
            </Typography>
          )}
          <RelationLink link={link} />
        </Stack>
      ))}
    </Stack>
  )
}
