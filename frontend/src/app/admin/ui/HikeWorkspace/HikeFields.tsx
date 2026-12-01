import { Box, Stack, Typography } from '@mui/material'
import {
  BookOpen,
  CalendarClock,
  Compass,
  FileText,
  Fingerprint,
  FlagTriangleRight,
  MapPin,
  Mountain,
  Signpost,
  Waypoints,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { HikeDates } from '../HikeDates'
import { Fields } from '../Fields'
import { EditorFieldRow } from '../EditorFieldRow'
import { HikeCards } from './HikeCards'
import { Panel, Panels } from './Panels'
import { fieldAt, withField } from '@/admin/persistence'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import { nonNull, record, type ReferenceOptions, type Schema, type Json } from '@/admin/resources'
import { hikePanelFields, hikeFieldScopes, type HikeFieldScope } from '@/admin/hikeWorkspace'
import messages from '@/admin/messages/en.json'

const c = messages.hikeEditor
const fieldLabels: Partial<Record<string, string>> = {
  title: c.title,
  tagline: c.tagline,
  summary_markdown: c.summary,
  description_markdown: c.article,
  geographic_label: c.geoLabel,
  time_zone: c.timeZone,
  location_id: c.location,
  route_scope: c.scope,
  direction: c.direction,
}

export function HikeFields({
  scope,
  schema,
  value,
  baseline,
  context,
  issues,
  references,
  onChange,
  translations,
}: {
  scope: HikeFieldScope
  schema: Schema
  value: Json
  baseline: Json
  context: FieldContext
  issues: Record<string, string>
  references: Record<string, ReferenceOptions>
  onChange: (next: Json) => void
  translations: (path: string, label: string) => ReactNode
}) {
  const paths = hikeFieldScopes(schema)[scope]
  function field(name: string, caption?: string) {
    const path = name.split('.')
    const key = path[path.length - 1]
    const parent = path.length === 1 ? schema : nonNull(schema.properties?.english ?? {})
    const shape = parent.properties?.[key]
    if (!shape || !fieldApplies(parent, key, value, context)) {
      return null
    }
    const longText = key.includes('markdown')
    const control = (
      <Fields
        compact
        bare
        context={context}
        schema={shape}
        value={fieldAt(value, path)}
        baseline={fieldAt(baseline, path)}
        path={name}
        references={references}
        issues={issues}
        label={key}
        displayLabel={caption ?? fieldLabels[key]}
        required={
          parent.required?.includes(key) && !(context.draftStorage && name === 'english.title')
        }
        onChange={(next) => {
          onChange(withField(value, path, next))
        }}
      />
    )
    return (
      <Box
        key={name}
        data-field={name}
        sx={{
          minWidth: 0,
          display: 'flex',
          gap: 0.5,
          alignItems: 'flex-start',
          ...(longText && {
            flexDirection: 'column-reverse',
            '& > :first-child': { width: '100%' },
            '& > :last-child': { alignSelf: 'flex-end' },
          }),
        }}
      >
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {longText ? control : <EditorFieldRow compact>{control}</EditorFieldRow>}
        </Box>
        {path[0] === 'english' && translations(key, fieldLabels[key] ?? key.replaceAll('_', ' '))}
      </Box>
    )
  }
  switch (scope) {
    case 'journey':
      return (
        <Panels minWidth="63rem" columns="minmax(0,.96fr) minmax(0,1.04fr)">
          <Panel title={c.identity} icon={Fingerprint}>
            {paths
              .filter((path) => !hikePanelFields.timeline.includes(path))
              .map((name) => field(name))}
          </Panel>
          <Panel title={c.timeline} icon={CalendarClock}>
            <HikeDates
              schema={schema}
              issues={issues}
              root={context}
              value={value}
              onChange={onChange}
            />
          </Panel>
        </Panels>
      )
    case 'route':
      return (
        <Stack gap={1.5}>
          <Panels>
            <Panel title={c.selectedRoute} icon={Waypoints}>
              {hikePanelFields.selectedRoute.map((name) => field(name))}
            </Panel>
            <Panel title={c.routeMetrics} icon={Mountain}>
              {hikePanelFields.metrics.map((name) => field(name))}
            </Panel>
          </Panels>
          <Panel title={c.classification} icon={Signpost}>
            <Panels>{hikePanelFields.classification.map((name) => field(name))}</Panels>
          </Panel>
        </Stack>
      )
    case 'geography':
      return (
        <Stack gap={1.5}>
          <Panels>
            <Panel title={c.placeNames} icon={Compass}>
              {field('english.geographic_label')}
            </Panel>
            <Panel title={c.stoppingPoint} icon={FlagTriangleRight}>
              {record(value).status === 'aborted' ? (
                hikePanelFields.stoppingPoint.map((name) => field(name))
              ) : (
                <>
                  <Typography>{messages.editor.readiness.inapplicable}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {c.stopReason}
                  </Typography>
                </>
              )}
            </Panel>
          </Panels>
          <Panel title={c.endpoints} icon={MapPin}>
            <Panels minWidth="36rem">
              {['start', 'end'].map((bound) => (
                <Stack key={bound} gap={1}>
                  <Typography color="text.secondary">
                    {messages.editor[bound as 'start' | 'end']}
                  </Typography>
                  {['point', 'latitude', 'longitude'].map((key) =>
                    field(
                      bound + '_' + key,
                      key === 'point' ? c.placeName : key === 'latitude' ? c.latitude : c.longitude,
                    ),
                  )}
                </Stack>
              ))}
            </Panels>
          </Panel>
        </Stack>
      )
    case 'englishContent':
      return (
        <Panels minWidth="63rem" columns="minmax(0,.84fr) minmax(0,1.36fr)">
          <Panel title={c.editorial} icon={BookOpen}>
            {hikePanelFields.introduction.map((name) => field(name))}
          </Panel>
          <Panel title={c.manuscript} icon={FileText}>
            {field(hikePanelFields.manuscript)}
          </Panel>
        </Panels>
      )
    case 'cards':
      return (
        <HikeCards
          schema={nonNull(schema.properties?.cards ?? {})}
          value={record(value).cards}
          context={context}
          issues={issues}
          onChange={(cards) => {
            onChange({ ...record(value), cards })
          }}
        />
      )
    case 'overnights':
    case 'lifecycle':
      return <Stack gap={1}>{paths.map((name) => field(name))}</Stack>
  }
}
