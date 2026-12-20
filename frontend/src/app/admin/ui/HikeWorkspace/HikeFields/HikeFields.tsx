import { memo, useContext, useCallback } from 'react'
import { Box, MenuItem, TextField } from '@mui/material'
import {
  IconBook,
  IconCalendarClock,
  IconCompass,
  IconFileText,
  IconFingerprint,
  IconPennant,
  IconMapPin,
  IconMountain,
  IconDirections,
} from '@tabler/icons-react'
import { useEditorRead } from '../../useEditorRead'
import {
  RouteScope,
  readRouteScope,
  templateStageLabel,
  templateStages,
} from '../../RouteScope/RouteScope'
import {
  HikeAutomation,
  HikeAutomationIndicator,
} from '../../HikeAutomationIndicator/HikeAutomationIndicator'
import { EditorComparison } from '../../EditorComparison/EditorComparison'
import { HikeDates } from '../../HikeDates/HikeDates'
import { Fields } from '../../Fields/Fields'
import { EditorFieldRow, EditorFormGroup } from '../../EditorFieldRow/EditorFieldRow'
import { formDimensions, pixels } from '../../adminFormLayout'
import { FieldHelp } from '../../FieldHelp/FieldHelp'
import { Panel, Panels, PanelStack } from '../../EditorPanels/EditorPanels'
import { HikeCards } from '../HikeCards/HikeCards'
import styles from './HikeFields.module.scss'
import { entityIcons } from '@/admin/entities'
import { api } from '@/admin/client'
import { canPopulateHikeField } from '@/admin/hikeAutomation'
import { fieldAt, withField } from '@/admin/persistence'
import { fieldApplies, type FieldContext } from '@/admin/fieldConditions'
import {
  adminFieldLabel,
  nonNull,
  record,
  text,
  valuesEqual,
  referencesFor,
  type Resource,
  type Schema,
  type Json,
} from '@/admin/resources'
import { hikePanelFields, type HikeFieldScope } from '@/admin/hikeWorkspace'
import messages from '@/admin/messages/en.json'

// Subgrid shares language rows across both columns. Resolve the standard label widths
// against one half of the identity panel since these rows cannot also be size containers.
const identityLabelWidths = Object.fromEntries(
  formDimensions.labels.map(({ minimum, width }) => [
    `@container identity (min-width: ${pixels(Math.max(768, 2 * minimum + formDimensions.gap))})`,
    { '& [data-editor-field-row] > div': { '--admin-field-label-width': pixels(width) } },
  ]),
)

const c = messages.hikeEditor
const fieldLabels: Partial<Record<string, string>> = {
  title: c.title,
  hiking_locality: c.hikingLocality,
  tagline: c.tagline,
  summary_markdown: c.summary,
  description_markdown: c.article,
  geographic_label: c.geoLabel,
  time_zone: c.timeZone,
  location_id: c.location,
  named_route_name: messages.tags.namedRouteName,
  named_route_url: messages.tags.namedRouteUrl,
}

type HikeFieldsProps = {
  scope: HikeFieldScope
  paths: string[]
  resource: Resource
  recordId: string
  namedRouteDisabled: boolean
  trailLocation: boolean
  schema: Schema
  value: Json
  baseline: Json
  editorContext: Omit<FieldContext, 'value' | 'schema'>
  issues: Record<string, string>
  onChange: (next: Json, shown: Json) => void
  onRelationshipChange: (field: 'location_id' | 'track_collection_id', next: Json) => void
}

function sameShownFields(first: Json, second: Json, paths: string[]) {
  if (first === second) {
    return true
  }
  const previous = record(first)
  const next = record(second)

  // Top-level fields can affect other sections' options or applicability.
  // Czech fields are rendered in their owning section and have no cross-section conditions.
  return (
    [...new Set([...Object.keys(previous), ...Object.keys(next)])].every(
      (key) => key === 'source' || valuesEqual(previous[key], next[key]),
    ) &&
    paths.every(
      (name) =>
        !name.startsWith('source.') ||
        valuesEqual(fieldAt(first, name.split('.')), fieldAt(second, name.split('.'))),
    )
  )
}

function unchangedSection(previous: HikeFieldsProps, next: HikeFieldsProps) {
  const { readinessFields: oldReadiness, ...oldContext } = previous.editorContext
  const { readinessFields, ...context } = next.editorContext

  return (
    previous.scope === next.scope &&
    previous.paths === next.paths &&
    previous.resource === next.resource &&
    previous.recordId === next.recordId &&
    previous.namedRouteDisabled === next.namedRouteDisabled &&
    previous.trailLocation === next.trailLocation &&
    previous.schema === next.schema &&
    previous.issues === next.issues &&
    previous.onChange === next.onChange &&
    previous.onRelationshipChange === next.onRelationshipChange &&
    valuesEqual(oldContext, context) &&
    valuesEqual(oldReadiness, readinessFields) &&
    sameShownFields(previous.value, next.value, next.paths) &&
    sameShownFields(previous.baseline, next.baseline, next.paths)
  )
}

export const HikeFields = memo(function HikeFields({
  scope,
  paths,
  resource,
  recordId,
  namedRouteDisabled,
  trailLocation,
  schema,
  value,
  baseline,
  editorContext,
  issues,
  onChange,
  onRelationshipChange,
}: HikeFieldsProps) {
  const context = { ...editorContext, schema: schema.title || '', value }
  const references = referencesFor(resource, value, recordId)
  const pendingWands = useContext(HikeAutomation)?.dirtyFields
  function modified(names: string[]) {
    return names.some((name) => {
      const path = name.split('.')
      return pendingWands?.has(name) || !valuesEqual(fieldAt(value, path), fieldAt(baseline, path))
    })
  }
  const current = record(value)
  const templateId = text(current.track_collection_id)
  const readTemplate = useCallback(
    async (signal: AbortSignal) =>
      record(
        await api('track-collections/' + encodeURIComponent(templateId), 'GET', undefined, signal),
      ),
    [templateId],
  )
  const template = useEditorRead(
    (scope === 'route' || (scope === 'geography' && current.status === 'aborted')) && templateId
      ? readTemplate
      : undefined,
  )
  const savedTemplate = text(record(baseline).track_collection_id)
  const replacementLocked = editorContext.savedStatus === 'ongoing' && Boolean(savedTemplate)

  let stageRangeIssue: Record<string, string>
  if (
    current.track_collection_id &&
    (current.start_stage == null) !== (current.end_stage == null)
  ) {
    if (current.start_stage == null) {
      stageRangeIssue = { start_stage: messages.tags.missingStart }
    } else {
      stageRangeIssue = { end_stage: messages.tags.missingEnd }
    }
  } else {
    stageRangeIssue = {}
  }

  const mandatory = new Set(['source.title', 'status', 'time_zone'])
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
  function field(
    name: string,
    {
      comparison = false,
      showManagedLabel = true,
    }: { comparison?: boolean; showManagedLabel?: boolean } = {},
  ) {
    const path = name.split('.')
    const key = path[path.length - 1]
    const parent = path.length === 1 ? schema : nonNull(schema.properties?.source ?? {})
    const shape = parent.properties?.[key]
    if (!shape || !fieldApplies(parent, key, value, context)) {
      return null
    }
    if (key === 'stop_stage') {
      const itinerary = templateStages(template.data)
      const start = itinerary.findIndex((stage) => stage.id === current.start_stage)
      const end = itinerary.findIndex((stage) => stage.id === current.end_stage)
      const selected =
        start < 0 || end < 0
          ? itinerary
          : itinerary.slice(Math.min(start, end), Math.max(start, end) + 1)
      if (current.route_direction === 'backward') {
        selected.reverse()
      }
      const label = adminFieldLabel(key)
      const stageLabels = new Map(
        selected.map((stage) => [
          text(stage.id),
          templateStageLabel(stage, current.route_direction === 'backward'),
        ]),
      )

      return (
        <EditorFieldRow
          key={key}
          labelAdornment={
            <HikeAutomationIndicator
              section={scope}
              field={key}
              fieldLabel={label}
              resolveLabel={(id) => stageLabels.get(id)}
            />
          }
        >
          <TextField
            select
            label={label}
            value={text(current.stop_stage)}
            data-admin-field-dirty={
              pendingWands?.has(key) ||
              !valuesEqual(current.stop_stage, record(baseline).stop_stage) ||
              undefined
            }
            disabled={!templateId}
            error={Boolean(issues[key])}
            helperText={issues[key]}
            onChange={(event) => {
              onChange({ ...current, stop_stage: event.target.value || null }, value)
            }}
          >
            <MenuItem value="">{messages.notSpecified}</MenuItem>
            {Array.from(stageLabels, ([id, stage]) => (
              <MenuItem key={id} value={id}>
                {stage}
              </MenuItem>
            ))}
          </TextField>
        </EditorFieldRow>
      )
    }
    const longText = key.includes('markdown')
    const label = fieldLabels[key] ?? adminFieldLabel(key)
    const labelAdornment = canPopulateHikeField(scope, name) ? (
      <HikeAutomationIndicator section={scope} field={name} fieldLabel={label} />
    ) : undefined
    const control = (
      <Fields
        compact
        disabled={
          (namedRouteDisabled && hikePanelFields.namedRoute.includes(key)) ||
          (replacementLocked && key === 'track_collection_id') ||
          (!current.track_collection_id && (key === 'start_stage' || key === 'end_stage'))
        }
        bare
        context={context}
        schema={shape}
        value={fieldAt(value, path)}
        baseline={fieldAt(baseline, path)}
        path={name}
        references={references}
        issues={issues}
        label={key}
        displayLabel={fieldLabels[key]}
        showManagedLabel={showManagedLabel}
        mandatory={mandatory.has(name) || parent.required?.includes(key)}
        required={
          parent.required?.includes(key) && !(context.draftStorage && name === 'source.title')
        }
        onChange={(next) => {
          if (key === 'location_id' || key === 'track_collection_id') {
            onRelationshipChange(key, next)
          } else {
            onChange(withField(value, path, next), value)
          }
        }}
      />
    )
    if (key === 'tag_ids') {
      return control
    }

    return (
      <Box
        key={name}
        data-field={name}
        data-admin-field-dirty={pendingWands?.has(name) || undefined}
        className={styles.field}
      >
        {comparison ? (
          control
        ) : (
          <EditorFieldRow editorial={longText} labelAdornment={labelAdornment}>
            {control}
          </EditorFieldRow>
        )}
      </Box>
    )
  }
  switch (scope) {
    case 'journey':
      return (
        <PanelStack>
          <Panel
            dirty={modified(
              paths.filter(
                (name) => name !== 'tag_ids' && !hikePanelFields.timeline.includes(name),
              ),
            )}
            title={c.identity}
            icon={IconFingerprint}
          >
            <Box className={styles.identity}>
              <Box className={styles.identityGrid} sx={identityLabelWidths}>
                <EditorFormGroup width="wide">
                  {field('source.title')}
                  {field('status')}
                  {paths
                    .filter(
                      (path) =>
                        !['source.title', 'source.hiking_locality', 'tag_ids', 'status'].includes(
                          path,
                        ) && !hikePanelFields.timeline.includes(path),
                    )
                    .map((name) => field(name))}
                </EditorFormGroup>
                <EditorFormGroup width="wide">{field('source.hiking_locality')}</EditorFormGroup>
              </Box>
            </Box>
          </Panel>
          {field('tag_ids')}
          <Panel
            dirty={modified(hikePanelFields.timeline)}
            title={c.timeline}
            icon={IconCalendarClock}
          >
            <HikeDates
              showAutomation
              schema={schema}
              issues={issues}
              root={context}
              value={value}
              baseline={baseline}
              onChange={(next) => {
                onChange(next, value)
              }}
            />
          </Panel>
        </PanelStack>
      )
    case 'supplementary':
      return <Panel formWidth="medium">{paths.map((name) => field(name))}</Panel>
    case 'route':
      return (
        <PanelStack>
          <Panel
            dirty={modified(hikePanelFields.selectedRoute)}
            title={c.selectedRoute}
            formWidth="wide"
            icon={entityIcons.trackCollection}
          >
            {field('location_id')}
            {field('track_collection_id')}
            {replacementLocked && <FieldHelp>{messages.routeScope.replacementOngoing}</FieldHelp>}
            {templateId && (
              <RouteScope
                key={templateId}
                value={readRouteScope(current)}
                stages={templateStages(template.data)}
                issues={issues}
                missing={{
                  ...stageRangeIssue,
                  ...(context.readinessFields?.includes('route_direction') && {
                    route_direction: messages.routeScope.required,
                  }),
                }}
                onChange={({ direction, start_stage, end_stage }) => {
                  onChange(
                    { ...current, route_direction: direction, start_stage, end_stage },
                    value,
                  )
                }}
              />
            )}
          </Panel>
          <Panels formWidths={['compact', 'standard']}>
            <Panel
              dirty={modified(hikePanelFields.metrics)}
              title={c.routeMetrics}
              icon={IconMountain}
              formWidth="compact"
            >
              {hikePanelFields.metrics.map((name) => field(name))}
            </Panel>
            <Panel
              dirty={modified(hikePanelFields.namedRoute)}
              title={messages.tags.namedRoute}
              disabled={namedRouteDisabled}
              unavailableReason={trailLocation ? messages.tags.namedRouteTrail : null}
              formWidth="standard"
              icon={IconDirections}
            >
              {hikePanelFields.namedRoute.map((name) => field(name))}
            </Panel>
          </Panels>
        </PanelStack>
      )
    case 'geography': {
      const stoppingPointApplies = current.status === 'aborted'
      return (
        <PanelStack>
          <Panels>
            <Panel
              title={c.placeNames}
              icon={IconCompass}
              formWidth="full"
              dirty={modified(['source.geographic_label'])}
            >
              {field('source.geographic_label')}
            </Panel>
            <Panel
              dirty={modified(hikePanelFields.stoppingPoint)}
              inapplicable={!stoppingPointApplies}
              unavailableReason={c.stopReason}
              title={c.stoppingPoint}
              formWidth="medium"
              icon={IconPennant}
            >
              {stoppingPointApplies ? (
                hikePanelFields.stoppingPoint.map((name) => field(name))
              ) : (
                <FieldHelp>{messages.editor.readiness.inapplicable}</FieldHelp>
              )}
            </Panel>
          </Panels>
          <Panel
            dirty={modified(paths.filter((path) => !hikePanelFields.stoppingPoint.includes(path)))}
            title={c.endpoints}
            icon={IconMapPin}
          >
            <EditorComparison
              columns={[messages.editor.start, messages.editor.end]}
              width="medium"
              rows={(['point', 'latitude', 'longitude'] as const).map((key) => ({
                label: key === 'point' ? c.placeName : c[key],
                required: [mandatory.has('start_' + key), mandatory.has('end_' + key)],
                indicators: [
                  <HikeAutomationIndicator
                    key="start"
                    section="geography"
                    field={'start_' + key}
                    fieldLabel={adminFieldLabel('start_' + key)}
                  />,
                  <HikeAutomationIndicator
                    key="end"
                    section="geography"
                    field={'end_' + key}
                    fieldLabel={adminFieldLabel('end_' + key)}
                  />,
                ],
                values: [
                  field('start_' + key, { comparison: true }),
                  field('end_' + key, { comparison: true }),
                ],
              }))}
            />
          </Panel>
        </PanelStack>
      )
    }
    case 'sourceContent':
      return (
        <PanelStack>
          <Panel
            dirty={modified(hikePanelFields.introduction)}
            title={c.editorial}
            icon={IconBook}
            formWidth="wide"
          >
            {hikePanelFields.introduction.map((name) => field(name))}
          </Panel>
          <Panel
            dirty={modified([hikePanelFields.manuscript])}
            title={c.manuscript}
            formWidth="full"
            icon={IconFileText}
          >
            {field(hikePanelFields.manuscript, { showManagedLabel: false })}
          </Panel>
        </PanelStack>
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
            onChange({ ...record(value), cards }, value)
          }}
        />
      )
  }
}, unchangedSection)
