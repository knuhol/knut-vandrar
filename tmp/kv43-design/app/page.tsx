'use client'

import { Box, Stack } from '@mui/material'
import { EntityHeader } from '@/app/admin/ui/EntityHeader'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { General, plannedHike as hike } from './General'

export default function GeneralPreview() {
  return (
    <Box
      component="main"
      sx={{
        width: '100%',
        maxWidth: '96rem',
        mx: 'auto',
        px: { xs: 2, md: 4, xl: 5 },
        py: { xs: 2, md: 4 },
      }}
    >
      <Stack spacing={2.5}>
        <EntityHeader entity="hike" name={hike.title} draft status="planned" />
        <EditorSections numbered initialSection="general">
          <General hike={hike} />
        </EditorSections>
      </Stack>
    </Box>
  )
}
