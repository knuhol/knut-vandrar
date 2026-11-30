import type { ReactNode } from 'react'
import { Button, Stack, Typography } from '@mui/material'

import messages from '@/admin/messages/en.json'
import type { Resource } from '@/admin/resources'
import { adminHref } from '@/admin/routes'

export function ResourceListHeader({
  resource,
  children,
}: {
  resource: Resource
  children?: ReactNode
}) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center">
      <Typography variant="h5" component="h1">
        {resource.label}
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        {children}
        <Button
          href={resource.uploadOnly ? undefined : adminHref(resource.name, 'new')}
          disabled={Boolean(resource.uploadOnly)}
        >
          {messages.create}
        </Button>
      </Stack>
    </Stack>
  )
}
