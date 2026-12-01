'use client'

import { Box, Stack } from '@mui/material'
import { EntityHeader } from '@/app/admin/ui/EntityHeader'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import type { SectionInfo } from '@/admin/editorStructure'
import { General } from '../General'
import { Route, Geography, Article } from './Planning'
import { Tracking, OvernightStays, Stages } from './Fieldwork'
import { InformationCards, Photos, Achievements } from './Documentation'
import { SampleSection } from './Presentation'
import { hike } from './Sample'
import c from '../../admin/messages/workspace.en.json'
import labels from '../../admin/messages/en.json'

const contents = {
  route: Route,
  geography: Geography,
  article: Article,
  cards: InformationCards,
  tracking: Tracking,
  overnights: OvernightStays,
  stages: Stages,
  photos: Photos,
  achievements: Achievements,
}
const structure: SectionInfo[] = [
  { id: 'general', title: labels.general, progress: 'ready' },
  ...Object.entries(c.sections).map(([id, title]) => ({
    id,
    title,
    progress: id === 'overnights' ? ('incomplete' as const) : ('ready' as const),
  })),
]
export default function Expedition() {
  return (
    <Box
      component="main"
      sx={{
        width: '100%',
        maxWidth: '112rem',
        mx: 'auto',
        px: { xs: 2, md: 4, xl: 5 },
        py: { xs: 2, md: 4 },
      }}
    >
      <Stack gap={2.5}>
        <EntityHeader entity="hike" name={hike.title} status="ongoing" draft />
        <EditorSections structure={structure} numbered linked initialSection="route">
          <General hike={hike} />
          {structure.slice(1).map(({ id, title, progress }) => {
            const Content = contents[id as keyof typeof contents]
            return (
              <SampleSection key={id} id={id} title={title} progress={progress}>
                <Content />
              </SampleSection>
            )
          })}
        </EditorSections>
      </Stack>
    </Box>
  )
}
