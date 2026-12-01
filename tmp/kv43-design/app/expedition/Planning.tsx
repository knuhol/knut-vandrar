'use client'

import { useState } from 'react'
import { Box, Stack, Tab, Tabs, Typography } from '@mui/material'
import {
  BookOpen,
  Compass,
  FileText,
  FlagTriangleRight,
  MapPin,
  Mountain,
  Signpost,
  Waypoints,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { EntityIcon } from '@/app/admin/ui/EntityList/DirectoryParts'
import { Panel } from '../General'
import {
  Columns,
  Field,
  Metric,
  Row,
  TextEntry,
  Translations,
  Value,
  fieldGrid,
  useSample,
} from './Presentation'
import { body, geo, route, summary, tagline } from './Sample'
import c from '../../admin/messages/workspace.en.json'

export function Route() {
  const [scope] = useSample(c.scope, c.entireTemplate)
  return (
    <Stack gap={1.5}>
      <Columns>
        <Panel title={c.selectedRoute} icon={<Waypoints size={19} />}>
          <Box sx={fieldGrid}>
            <Row label={c.location}>
              <Stack direction="row" gap={1} alignItems="center">
                <EntityIcon entity="trail" />
                Bergslagsleden
              </Stack>
            </Row>
            <Row label={c.templateName}>
              <Field label={c.templateName} initial={route} options={[route]}/>
            </Row>
            <Row label={c.scope}>
              <Field label={c.scope} initial={c.entireTemplate} options={[c.entireTemplate,c.partialTemplate]}/>
            </Row>
            {scope===c.partialTemplate && <><Row label={c.firstStage}><Field label={c.firstStage} initial="17" type="number"/></Row><Row label={c.lastStage}><Field label={c.lastStage} initial="12" type="number"/></Row></>}
          </Box>
        </Panel>
        <Panel title={c.routeMetrics} icon={<Mountain size={19} />}>
          <Box sx={fieldGrid}>
            {[
              [c.distance, '280 km'],
              [c.ascent, '4,210 m'],
              [c.descent, '4,145 m'],
            ].map(([label, initial]) => (
              <Metric key={label} label={label} initial={initial} />
            ))}
          </Box>
        </Panel>
      </Columns>
      <Panel title={c.classification} icon={<Signpost size={19} />}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'repeat(3,minmax(0,1fr))' },
            gap: 2,
          }}
        >
          {[
            [c.classificationType, [c.fullTrail, c.trailSection]],
            [c.direction, [c.northbound, c.southbound]],
            [c.shape, [c.pointToPoint, c.loop]],
          ].map(([label, items]) => (
            <Stack key={String(label)} spacing={0.75}>
              <Typography color="text.secondary">{label}</Typography>
              <Field label={String(label)} initial={items[0]} options={items as string[]} />
            </Stack>
          ))}
        </Box>
      </Panel>
    </Stack>
  )
}
export function Geography() {
  return (
    <Stack gap={1.5}>
      <Columns ratio="minmax(0,1.35fr) minmax(0,1fr)">
        <Panel title={c.placeNames} icon={<Compass size={19} />}>
          <TextEntry label={c.geoLabel} initial={geo} />
        </Panel>
        <Panel title={c.stoppingPoint} icon={<FlagTriangleRight size={19} />}>
          <Stack spacing={0.5}>
            <Typography>{c.notApplicable}</Typography>
            <Typography variant="body2" color="text.secondary">
              {c.stopReason}
            </Typography>
          </Stack>
        </Panel>
      </Columns>
      <Panel title={c.endpoints} icon={<MapPin size={19} />}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(5rem, .45fr) repeat(2, minmax(0,1fr))',
            gap: 1.25,
            alignItems: 'center',
          }}
        >
          <Box />
          <Typography color="text.secondary">{c.start}</Typography>
          <Typography color="text.secondary">{c.end}</Typography>
          <Typography color="text.secondary">{c.place}</Typography>
          <Field label={c.start + ' · ' + c.place} initial="Stenkällegården" />
          <Field label={c.end + ' · ' + c.place} initial="Kloten" />
          <Typography color="text.secondary">{c.coordinates}</Typography>
          <Value source="template">58.694° N · 14.565° E</Value>
          <Value source="template">59.902° N · 15.307° E</Value>
        </Box>
      </Panel>
    </Stack>
  )
}
export function Article() {
  const [tab, setTab] = useState(0)
  const [article] = useSample(c.manuscript, body.en)
  return (
    <Columns ratio="minmax(0,.84fr) minmax(0,1.36fr)">
      <Panel title={c.editorial} icon={<BookOpen size={19} />}>
        <Stack spacing={1.5}>
          <TextEntry label={c.tagline} initial={tagline} />
          <TextEntry label={c.summary} initial={summary} rows={4} />
        </Stack>
      </Panel>
      <Panel title={c.manuscript} icon={<FileText size={19} />}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
          <Tabs
            value={tab}
            onChange={(_, value: number) => setTab(value)}
            aria-label={c.manuscript}
            sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.75 } }}
          >
            <Tab label={c.markdown} />
            <Tab label={c.preview} />
          </Tabs>
          <Translations label={c.manuscript} initial={body} long />
        </Stack>
        {tab === 0 ? (
          <Field label={c.manuscript} initial={body.en} rows={10} />
        ) : (
          <Box
            sx={{ px: 1.5, '& h2': { typography: 'h6', mt: 1 }, '& p': { typography: 'body1' } }}
          >
            <ReactMarkdown>{article}</ReactMarkdown>
          </Box>
        )}
      </Panel>
    </Columns>
  )
}
