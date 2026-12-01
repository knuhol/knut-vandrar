'use client'

import { useState, type ComponentType } from 'react'
import { Box, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { AccommodationOption } from './AccommodationOption'
import { HikeDates } from './HikeDates'
import { EditorFieldRow } from './EditorFieldRow'
import { EditorSection } from './EditorSection'
import { HikeImportBadge } from './HikeImportBadge'
import { MonthField } from './MonthField'
import { DateTimeField } from './DateTimeField'
import { ReferenceField } from './ReferenceField'
import { editorFieldSections } from '@/admin/editorStructure'
import messages from '@/admin/messages/en.json'
import { fieldApplies, variantApplies, type FieldContext } from '@/admin/fieldConditions'

import {
  orderedFields,
  arrayItemSchema,
  fieldLabels,
  fieldWidgets,
  hikeImportFields,
  valuesEqual,
  referenceResources,
  text,
  initialValue,
  nonNull,
  record,
  resolve,
  type Json,
  type Schema,
  type ReferenceOptions,
} from '@/admin/resources'

const enumOptionRenderers: Partial<Record<string, ComponentType<{ value: string }>>> = {
  AccommodationType: AccommodationOption,
}

interface FieldProps {
  sections?: ReturnType<typeof editorFieldSections>
  schema: Schema
  context?: FieldContext
  references?: Record<string, ReferenceOptions>
  bare?: boolean
  reference?: string
  value: Json
  baseline?: Json
  onChange: (value: Json) => void
  label: string
  required?: boolean
}

export function Fields({
  schema,
  sections,
  value,
  baseline,
  onChange,
  label,
  reference,
  references,
  required = false,
  bare = false,
  context,
}: FieldProps) {
  const field = nonNull(schema)
  const root = context ?? { schema: field.title || '', value }
  const [preview, setPreview] = useState(false)
  const labelText =
    (root.schema === 'HikeWrite' && label === 'status'
      ? messages.entityList.lifecycle
      : fieldLabels[label]) ?? label.replaceAll('_', ' ')
  const scopedReference = references?.[label]
  const relation = reference || scopedReference?.resource || referenceResources[label]
  if (fieldWidgets[label] === 'months') {
    return <MonthField value={value} onChange={onChange} />
  }
  if (relation && field.type !== 'array') {
    return (
      <ReferenceField
        key={`${relation}:${JSON.stringify(scopedReference?.filters || {})}`}
        resource={relation}
        filters={scopedReference?.filters}
        helperText={scopedReference?.helperText}
        optionLabel={scopedReference?.optionLabel}
        selectedName={relation === 'regions' ? root.regionNames?.[text(value)] : undefined}
        resolveSelected={scopedReference?.resolveSelected || relation === 'regions'}
        value={value}
        onChange={onChange}
        required={required}
        label={scopedReference?.label || labelText}
      />
    )
  }
  if (field.oneOf) {
    const options = field.oneOf
      .filter((option) => variantApplies(option, root))
      .map((option) => {
        const resolved = resolve(option)
        return {
          ...resolved,
          properties: Object.fromEntries(
            Object.entries(resolved.properties || {}).map(([key, child]) => [key, resolve(child)]),
          ),
        }
      })
    const current = record(value)
    const selected =
      options.find((option) => option.properties.type.const === current.type) || options[0]
    return (
      <Stack spacing={2}>
        {options.length > 1 && (
          <TextField
            size="small"
            select
            label={`${labelText} type`}
            value={text(current.type || selected.properties.type.const || '')}
            onChange={(event) => {
              const next = options.find(
                (option) => option.properties.type.const === event.target.value,
              )
              if (next) {
                onChange(initialValue(next))
              }
            }}
          >
            {options.map((option) => (
              <MenuItem
                key={text(option.properties.type.const)}
                value={text(option.properties.type.const)}
              >
                {option.properties.type.const === 'gpx_collection'
                  ? messages.gpxDownloads
                  : text(option.properties.type.const).replaceAll('_', ' ')}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Fields
          context={root}
          references={references}
          schema={selected}
          value={value}
          baseline={baseline}
          onChange={onChange}
          label={label}
          bare={bare}
          required={required}
        />
      </Stack>
    )
  }
  if (field.properties) {
    const current = record(value)
    const groups = sections ?? editorFieldSections(field, value)
    if (groups.length > 0) {
      return (
        <Stack spacing={2}>
          {groups.map(({ group, fields, title, progress, summary, disabled }) => {
            if (disabled) {
              return (
                <EditorSection
                  key={group.title}
                  sectionId={group.title}
                  title={title}
                  disabled
                  progress={progress}
                  summary={summary}
                />
              )
            }
            const properties = Object.fromEntries(
              fields.map((key) => [key, field.properties?.[key] ?? {}]),
            )
            const journey = field.title === 'HikeWrite' && group.title === 'journey'
            if (journey) {
              for (const key of [
                'planned_start_at',
                'planned_end_at',
                'actual_start_at',
                'actual_end_at',
              ]) {
                delete properties[key]
              }
            }
            const entries = Object.entries(properties)
            const single =
              entries.length === 1 &&
              (nonNull(entries[0][1]).properties || nonNull(entries[0][1]).oneOf)
                ? entries[0]
                : undefined
            return (
              <EditorSection
                key={group.title}
                sectionId={field.title === root.schema ? group.title : undefined}
                progress={sections ? undefined : progress}
                summary={sections ? undefined : summary}
                title={title}
                dirty={
                  baseline !== undefined &&
                  group.fields.some((key) => !valuesEqual(current[key], record(baseline)[key]))
                }
              >
                <Fields
                  context={root}
                  references={references}
                  schema={
                    single ? single[1] : { type: 'object', properties, required: field.required }
                  }
                  value={single ? (current[single[0]] ?? null) : value}
                  baseline={single ? record(baseline)[single[0]] : baseline}
                  label={messages.editorSections[group.title]}
                  onChange={(next) => {
                    onChange(single ? { ...current, [single[0]]: next } : next)
                  }}
                  bare
                />
                {journey && (
                  <HikeDates schema={field} value={value} root={root} onChange={onChange} />
                )}
              </EditorSection>
            )
          })}
        </Stack>
      )
    }
    const showImportBadges = root.schema === 'HikeWrite'
    const grid = (
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          columnGap: 3,
          rowGap: 1.5,
        }}
      >
        {orderedFields(field)
          .filter(
            ([key, child]) =>
              resolve(child).const === undefined && fieldApplies(field, key, value, root),
          )
          .map(([key, child]) => (
            <Box key={key} sx={{ minWidth: 0 }}>
              {showImportBadges && hikeImportFields.has(key) && (
                <Box sx={{ pb: 1 }}>
                  <HikeImportBadge />
                </Box>
              )}
              <EditorFieldRow>
                <Fields
                  context={root}
                  references={references}
                  schema={child}
                  value={current[key] ?? null}
                  baseline={record(baseline)[key]}
                  onChange={(next) => {
                    const updated = { ...current, [key]: next }
                    onChange(
                      label === 'discovery_bounds' &&
                        Object.values(updated).every((coordinate) => coordinate == null)
                        ? null
                        : updated,
                    )
                  }}
                  label={key}
                  required={
                    field.required?.includes(key) &&
                    (label !== 'discovery_bounds' ||
                      Object.values(current).some((coordinate) => coordinate != null))
                  }
                  bare={bare && orderedFields(field).length === 1}
                />
              </EditorFieldRow>
            </Box>
          ))}
      </Box>
    )
    if (bare) {
      return grid
    }
    return (
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
        <Stack spacing={3}>
          <Typography variant="h6" component="h3">
            {labelText}
          </Typography>
          {grid}
        </Stack>
      </Paper>
    )
  }
  if (field.type === 'array' && field.items) {
    const items = field.items
    const current = Array.isArray(value) ? value : []
    function selectableItems(index?: number): Schema {
      const schema = arrayItemSchema(field, current, index)
      return field['x-unique-by'] && schema.oneOf
        ? {
            ...schema,
            oneOf: schema.oneOf.filter((option) => variantApplies(option, root)),
          }
        : schema
    }
    const addition = selectableItems()
    const canAdd = !addition.oneOf || addition.oneOf.length > 0
    const addButton = (
      <Button
        variant="outlined"
        disabled={!canAdd}
        onClick={() => {
          if (canAdd) {
            onChange([...current, initialValue(addition)])
          }
        }}
      >
        {messages.add}
        {labelText}
      </Button>
    )
    return (
      <Stack spacing={2}>
        {!bare && <Typography component="h3">{labelText}</Typography>}
        {current.map((entry, index) => {
          const itemSchema = nonNull(items)
          const selected = itemSchema.oneOf?.find(
            (option) =>
              resolve(resolve(option).properties?.type || {}).const === record(entry).type,
          )
          if (selected && !variantApplies(selected, root)) {
            return null
          }
          return (
            <Stack key={index} spacing={1}>
              <Fields
                context={root}
                references={references}
                schema={selectableItems(index)}
                reference={relation}
                value={entry}
                label={`${label === 'region_ids' ? messages.editor.region : label === 'country_codes' ? messages.editor.countryCode : labelText} ${text(index + 1)}`}
                onChange={(next) => {
                  onChange(current.map((item, position) => (position === index ? next : item)))
                }}
                required
              />
              <Stack direction="row" spacing={1} alignItems="flex-start">
                <Button
                  color="error"
                  variant="outlined"
                  onClick={() => {
                    onChange(current.filter((_, position) => position !== index))
                  }}
                >
                  {messages.remove}
                </Button>
              </Stack>
            </Stack>
          )
        })}
        <Stack direction="row">{addButton}</Stack>
      </Stack>
    )
  }
  const enumValues = field.enum || (field.type === 'boolean' ? [true, false] : undefined)
  if (enumValues) {
    const Option = field.title ? enumOptionRenderers[field.title] : undefined

    return (
      <TextField
        size="small"
        select
        label={labelText}
        required={required}
        value={value === null ? '' : text(value)}
        onChange={(event) => {
          onChange(enumValues.find((option) => text(option) === event.target.value) ?? null)
        }}
      >
        {!required && <MenuItem value="">{messages.notSpecified}</MenuItem>}
        {enumValues.map((option) => (
          <MenuItem
            key={text(option)}
            value={text(option)}
            disabled={label === 'status' && option === 'ongoing' && root.ongoingUnavailable}
          >
            {Option ? <Option value={text(option)} /> : text(option).replaceAll('_', ' ')}
          </MenuItem>
        ))}
      </TextField>
    )
  }
  if (field.format === 'date-time') {
    return (
      <DateTimeField
        hikeZone={
          typeof record(root.value).time_zone === 'string'
            ? text(record(root.value).time_zone)
            : undefined
        }
        value={typeof value === 'string' ? value : null}
        label={labelText}
        required={required}
        onChange={onChange}
      />
    )
  }
  const markdown = label.includes('markdown')
  const numeric = field.type === 'number' || field.type === 'integer'
  return (
    <Stack spacing={1}>
      <TextField
        size="small"
        label={labelText}
        required={required}
        value={value ?? ''}
        helperText={resolve(schema).description || field.description}
        multiline={markdown || label.includes('note') || label === 'description'}
        minRows={markdown ? 4 : undefined}
        type={numeric ? 'number' : field.format === 'date' ? 'date' : 'text'}
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: {
            min: field.minimum,
            max: field.maximum,
            minLength: field.minLength,
            maxLength: field.maxLength,
            step: field.type === 'integer' ? 1 : 'any',
          },
        }}
        onChange={(event) => {
          onChange(
            event.target.value === ''
              ? null
              : numeric
                ? Number(event.target.value)
                : event.target.value,
          )
        }}
      />
      {markdown && (
        <>
          <Button
            variant="text"
            onClick={() => {
              setPreview(!preview)
            }}
          >
            {preview ? messages.hidePreview : messages.previewMarkdown}
          </Button>
          {preview && (
            <Box sx={{ overflowWrap: 'anywhere', '& p + p': { mt: 2 } }}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{text(value || '')}</ReactMarkdown>
            </Box>
          )}
        </>
      )}
    </Stack>
  )
}
