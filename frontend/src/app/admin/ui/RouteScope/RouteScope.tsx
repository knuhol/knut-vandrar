import { useState } from 'react'
import {
  FormControl,
  FormControlLabel,
  FormLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
} from '@mui/material'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'
import styles from './RouteScope.module.scss'
import { record, text, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

const labels = messages.routeScope

export type RouteScopeValue = {
  direction: 'forward' | 'backward' | null
  start_stage: string | null
  end_stage: string | null
}

export const emptyRouteScope: RouteScopeValue = {
  direction: null,
  start_stage: null,
  end_stage: null,
}

export function readRouteScope(value: Record<string, Json>): RouteScopeValue {
  return {
    direction:
      value.route_direction === 'forward' || value.route_direction === 'backward'
        ? value.route_direction
        : null,
    start_stage: text(value.start_stage) || null,
    end_stage: text(value.end_stage) || null,
  }
}

export function templateStages(value?: Record<string, Json>) {
  return Array.isArray(value?.stages) ? value.stages.map((stage) => record(stage)) : []
}

export function templateStageLabel(stage: Record<string, Json>, reversed = false) {
  return (
    text(reversed ? stage.reverse_label : stage.label) ||
    labels.stagePosition.replace('{position}', String(Number(stage.position) + 1))
  )
}

export function RouteScope({
  value,
  stages = [],
  disabled = false,
  issues = {},
  missing = {},
  onChange,
}: {
  value: RouteScopeValue
  stages?: Record<string, Json>[]
  disabled?: boolean
  issues?: Record<string, string>
  missing?: Record<string, string>
  onChange: (scope: RouteScopeValue) => void
}) {
  const [range, setRange] = useState(Boolean(value.start_stage || value.end_stage))
  const actualRange = stages.length > 1 && range
  const start = stages.findIndex((stage) => stage.id === value.start_stage)
  const end = stages.findIndex((stage) => stage.id === value.end_stage)
  const inferred = actualRange && start >= 0 && end >= 0 && start !== end
  function selectStage(key: 'start_stage' | 'end_stage', id: string | null) {
    const next = { ...value, [key]: id, direction: null }
    const first = stages.findIndex((stage) => stage.id === next.start_stage)
    const last = stages.findIndex((stage) => stage.id === next.end_stage)
    if (first >= 0 && last >= 0 && first !== last) {
      onChange({ ...next, direction: first < last ? 'forward' : 'backward' })
    } else {
      onChange(next)
    }
  }

  return (
    <Stack className={styles.scope}>
      {stages.length > 1 && (
        <EditorFieldRow>
          <FormControl disabled={disabled} required>
            <FormLabel>{labels.scope}</FormLabel>
            <RadioGroup
              row
              aria-label={labels.scope}
              aria-required
              value={actualRange ? 'range' : 'whole'}
              onChange={(_, next) => {
                setRange(next === 'range')
                onChange(emptyRouteScope)
              }}
            >
              <FormControlLabel value="whole" control={<Radio />} label={labels.whole} />
              <FormControlLabel value="range" control={<Radio />} label={labels.range} />
            </RadioGroup>
          </FormControl>
        </EditorFieldRow>
      )}
      {actualRange &&
        (['start_stage', 'end_stage'] as const).map((field) => {
          const label = field === 'start_stage' ? labels.startStage : labels.endStage
          return (
            <EditorFieldRow key={field}>
              <TextField
                select
                data-field={field}
                data-admin-field-missing={(Boolean(missing[field]) && !issues[field]) || undefined}
                label={label}
                required
                disabled={disabled}
                value={value[field] || ''}
                error={Boolean(issues[field])}
                helperText={issues[field] || missing[field]}
                onChange={(event) => {
                  selectStage(field, event.target.value || null)
                }}
              >
                {stages.map((stage) => (
                  <MenuItem key={text(stage.id)} value={text(stage.id)}>
                    {templateStageLabel(stage)}
                  </MenuItem>
                ))}
              </TextField>
            </EditorFieldRow>
          )
        })}
      {actualRange && (start < 0 || end < 0) && issues.route_direction && (
        <FieldHelp error>{labels.rangeRequired}</FieldHelp>
      )}
      {!inferred && (!actualRange || (start >= 0 && end >= 0)) && (
        <EditorFieldRow>
          <FormControl
            required
            disabled={disabled}
            data-field="route_direction"
            error={Boolean(issues.route_direction)}
          >
            <FormLabel>{labels.direction}</FormLabel>
            <RadioGroup
              row
              aria-label={labels.direction}
              aria-required
              value={value.direction ?? ''}
              onChange={(_, direction) => {
                onChange({ ...value, direction: direction === 'backward' ? 'backward' : 'forward' })
              }}
            >
              {(['forward', 'backward'] as const).map((direction) => {
                const first = stages.at(actualRange ? start : 0)
                const last = stages.at(actualRange ? end : -1)
                const from = direction === 'forward' ? first?.start : last?.end
                const to = direction === 'forward' ? last?.end : first?.start
                const label =
                  from && to
                    ? labels.endpoints
                        .replace('{name}', labels[direction])
                        .replace('{start}', text(from))
                        .replace('{end}', text(to))
                    : labels[direction]

                return (
                  <FormControlLabel
                    key={direction}
                    value={direction}
                    control={<Radio />}
                    label={label}
                  />
                )
              })}
            </RadioGroup>
            {(issues.route_direction || missing.route_direction) && (
              <FieldHelp error={Boolean(issues.route_direction)}>
                {issues.route_direction || missing.route_direction}
              </FieldHelp>
            )}
          </FormControl>
        </EditorFieldRow>
      )}
    </Stack>
  )
}
