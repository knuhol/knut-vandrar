import { Fragment } from 'react'
import { Box, Button, FormLabel, Stack, Typography } from '@mui/material'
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
import { HikeAutomationComparisonCell, HikeAutomationIndicator } from '../HikeAutomationIndicator'
import { HikeDates } from '../HikeDates'
import { Fields } from '../Fields'
import { EditorFieldRow } from '../EditorFieldRow'
import { HikeCards } from './HikeCards'
import { Panel, Panels } from './Panels'
import { canPopulateHikeField } from '@/admin/hikeAutomation'
import { fieldAt, withField } from '@/admin/persistence'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import {
  text,
  fieldLabels as sharedFieldLabels,
  nonNull,
  record,
  valuesEqual,
  type ReferenceOptions,
  type Schema,
  type Json,
} from '@/admin/resources'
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
  lifecycle,
  schema,
  value,
  baseline,
  context,
  issues,
  references,
  onChange,
  onRelationshipChange,
}: {
  lifecycle?: React.ReactNode
  scope: HikeFieldScope
  schema: Schema
  value: Json
  baseline: Json
  context: FieldContext
  issues: Record<string, string>
  references: Record<string, ReferenceOptions>
  onChange: (next: Json) => void
  onRelationshipChange: (field: 'location_id' | 'track_collection_id', next: Json) => void
}) {
  const paths = hikeFieldScopes(schema)[scope]
  function modified(names: string[]) {
    return names.some((name) => {
      const path = name.split('.')
      return !valuesEqual(fieldAt(value, path), fieldAt(baseline, path))
    })
  }
  const current = record(value)
  const mandatory = new Set(['english.title', 'status', 'time_zone'])
  for (const [left, right] of [
    ['start_latitude', 'start_longitude'],
    ['end_latitude', 'end_longitude'],
    ['stop_latitude', 'stop_longitude'],
    ['start_stage', 'end_stage'],
  ]) {
    if (current[left] != null) {
      mandatory.add(right)
    }
    if (current[right] != null) {
      mandatory.add(left)
    }
  }
  if (current.stop_stage != null) {
    mandatory.add('stop_latitude')
    mandatory.add('stop_longitude')
  }
  if (Array.isArray(current.overnights) && current.overnights.length > 0) {
    mandatory.add('overnights_recorded_at')
  }
  function field(name: string, caption?: string, comparison = false) {
    const path = name.split('.')
    const key = path[path.length - 1]
    const parent = path.length === 1 ? schema : nonNull(schema.properties?.english ?? {})
    const shape = parent.properties?.[key]
    if (!shape || !fieldApplies(parent, key, value, context)) {
      return null
    }
    const longText = key.includes('markdown')
    const section = scope === 'lifecycle' ? 'journey' : scope
    const automationSection =
      section === 'geoLabel' || section === 'overnights' ? undefined : section
    const label = caption ?? fieldLabels[key] ?? sharedFieldLabels[key] ?? key
    const labelAdornment =
      automationSection && canPopulateHikeField(automationSection, name) ? (
        <HikeAutomationIndicator section={automationSection} field={name} fieldLabel={label} />
      ) : undefined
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
        displayLabel={
          scope === 'geoLabel' ? messages.galleryLanguages.en : (caption ?? fieldLabels[key])
        }
        mandatory={mandatory.has(name) || parent.required?.includes(key)}
        required={
          parent.required?.includes(key) && !(context.draftStorage && name === 'english.title')
        }
        onChange={(next) => {
          if (key === 'location_id' || key === 'track_collection_id') {
            onRelationshipChange(key, next)
          } else {
            onChange(withField(value, path, next))
          }
        }}
      />
    )
    return (
      <Box
        key={name}
        data-field={name}
        sx={{
          minWidth: 0,
          position: 'relative',
          ...((scope === 'journey' || scope === 'route' || scope === 'lifecycle') && {
            '--admin-field-label-width': '9rem',
          }),
        }}
      >
        {comparison ? (
          <HikeAutomationComparisonCell section="geography" field={name} fieldLabel={label}>
            {control}
          </HikeAutomationComparisonCell>
        ) : (
          <EditorFieldRow
            compact
            stacked={longText || key === 'tagline'}
            labelAdornment={labelAdornment}
          >
            {control}
          </EditorFieldRow>
        )}
      </Box>
    )
  }
  switch (scope) {
    case 'journey':
      return (
        <Panels minWidth="63rem" columns="minmax(0,.96fr) minmax(0,1.04fr)">
          <Panel
            dirty={modified([
              'status',
              ...paths.filter((name) => !hikePanelFields.timeline.includes(name)),
            ])}
            title={c.identity}
            icon={Fingerprint}
          >
            {field('english.title')}
            {lifecycle}
            {paths
              .filter(
                (path) => path !== 'english.title' && !hikePanelFields.timeline.includes(path),
              )
              .map((name) => field(name))}
          </Panel>
          <Panel dirty={modified(hikePanelFields.timeline)} title={c.timeline} icon={CalendarClock}>
            <HikeDates
              showAutomation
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
            <Panel
              dirty={modified(hikePanelFields.selectedRoute)}
              title={c.selectedRoute}
              icon={Waypoints}
            >
              {hikePanelFields.selectedRoute.map((name) => field(name))}
            </Panel>
            <Panel dirty={modified(hikePanelFields.metrics)} title={c.routeMetrics} icon={Mountain}>
              {hikePanelFields.metrics.map((name) => field(name))}
            </Panel>
          </Panels>
          <Panel
            dirty={modified(hikePanelFields.classification)}
            title={c.classification}
            icon={Signpost}
          >
            <Panels>{hikePanelFields.classification.map((name) => field(name))}</Panels>
          </Panel>
        </Stack>
      )
    case 'geography': {
      const stoppingPointApplies = current.status === 'aborted'
      return (
        <Stack gap={1.5}>
          <Panels>
            <Panel title={c.placeNames} icon={Compass}>
              <Typography>
                {text(record(record(value).english).geographic_label) ||
                  messages.editor.noneRecorded}
              </Typography>
              <Button href="#geographic-label-translations" size="small">
                {c.geoTranslations}
              </Button>
            </Panel>
            <Panel
              dirty={modified(hikePanelFields.stoppingPoint)}
              inapplicable={!stoppingPointApplies}
              title={c.stoppingPoint}
              icon={FlagTriangleRight}
            >
              {stoppingPointApplies ? (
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
          <Panel
            dirty={modified(paths.filter((path) => !hikePanelFields.stoppingPoint.includes(path)))}
            title={c.endpoints}
            icon={MapPin}
          >
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'minmax(4rem,auto) repeat(2,minmax(0,1fr))',
                gap: 1,
                alignItems: 'center',
                '& .MuiInputLabel-root': { clipPath: 'inset(50%)', width: 1, height: 1 },
                '& legend': { width: 0 },
                '& .MuiTextField-root': { width: '100%' },
              }}
            >
              <Box />
              {['start', 'end'].map((bound) => (
                <Typography color="text.secondary" key={bound}>
                  {messages.editor[bound as 'start' | 'end']}
                </Typography>
              ))}
              {(['point', 'latitude', 'longitude'] as const).map((key) => (
                <Fragment key={key}>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1,
                    }}
                  >
                    <FormLabel
                      component="span"
                      required={mandatory.has('start_' + key) || mandatory.has('end_' + key)}
                      sx={{ font: 'inherit' }}
                    >
                      {key === 'point' ? c.placeName : c[key]}
                    </FormLabel>
                  </Typography>
                  {['start', 'end'].map((bound) => field(bound + '_' + key, undefined, true))}
                </Fragment>
              ))}
            </Box>
          </Panel>
        </Stack>
      )
    }
    case 'englishContent':
      return (
        <Panels minWidth="63rem" columns="minmax(0,.84fr) minmax(0,1.36fr)">
          <Panel dirty={modified(hikePanelFields.introduction)} title={c.editorial} icon={BookOpen}>
            {hikePanelFields.introduction.map((name) => field(name))}
          </Panel>
          <Panel
            dirty={modified([hikePanelFields.manuscript])}
            title={c.manuscript}
            icon={FileText}
          >
            {field(hikePanelFields.manuscript)}
          </Panel>
        </Panels>
      )
    case 'cards':
      return (
        <HikeCards
          baseline={record(baseline).cards}
          schema={nonNull(schema.properties?.cards ?? {})}
          value={record(value).cards}
          context={context}
          issues={issues}
          onChange={(cards) => {
            onChange({ ...record(value), cards })
          }}
        />
      )
    case 'geoLabel':
    case 'overnights':
    case 'lifecycle':
      return <Stack gap={1}>{paths.map((name) => field(name))}</Stack>
  }
}
