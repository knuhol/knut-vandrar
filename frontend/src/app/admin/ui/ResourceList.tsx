'use client'

import { useState } from 'react'
import { useList } from '@refinedev/core'
import { Box, Button, Card, CardActions, CardContent, Stack, Typography } from '@mui/material'

import { AdminMessage } from './AdminMessage'
import { DiscoveryControl } from './DiscoveryControl'
import { DraftBadge } from './DraftBadge'
import messages from '@/admin/messages/en.json'
import { text, title, type Json, type Resource } from '@/admin/resources'
import { adminHref } from '@/admin/routes'

export function ResourceList({ resource }: { resource: Resource }) {
  const [page, setPage] = useState(1)
  const { result, query } = useList({
    resource: resource.name,
    pagination: { currentPage: page, pageSize: 10 },
  })
  return (
    <>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h5" component="h1">
          {resource.label}
        </Typography>
        <Button
          data-link-kind="button"
          href={resource.uploadOnly ? undefined : adminHref(resource.name, 'new')}
          disabled={Boolean(resource.uploadOnly)}
        >
          {messages.create}
        </Button>
      </Stack>
      {resource.kind === 'hike' && <DiscoveryControl />}
      {query.isLoading && <Typography>{messages.loading}</Typography>}
      {query.error && <AdminMessage message={query.error.message} severity="error" />}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          gap: 2,
        }}
      >
        {result.data.map((row) => (
          <Card key={text(row.id)} variant="outlined">
            <CardContent>
              {row.published === false && (
                <Box sx={{ mb: 1 }}>
                  <DraftBadge />
                </Box>
              )}
              <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>
                {title(row as Json)}
              </Typography>
              {row.published !== false && (
                <Typography variant="body2">
                  {resource.manualLocales ? messages.published : text(row.status || resource.kind)}
                </Typography>
              )}
              <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
                {text(row.id)}
              </Typography>
            </CardContent>
            <CardActions>
              <Button data-link-kind="button" href={adminHref(resource.name, text(row.id))}>
                {messages.edit}
              </Button>
            </CardActions>
          </Card>
        ))}
      </Box>
      {!query.isLoading && result.total === 0 && <Typography>{messages.noRecordsYet}</Typography>}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }} alignItems="center">
        <Button
          variant="outlined"
          disabled={page === 1}
          onClick={() => {
            setPage(page - 1)
          }}
        >
          {messages.previous}
        </Button>
        <Typography>
          {messages.page}
          {page}
          {messages.separator}
          {result.total}
          {messages.records}
        </Typography>
        <Button
          variant="outlined"
          disabled={page * 10 >= (result.total || 0)}
          onClick={() => {
            setPage(page + 1)
          }}
        >
          {messages.next}
        </Button>
      </Stack>
    </>
  )
}
