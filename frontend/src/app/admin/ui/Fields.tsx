'use client'

import { useContext, useState, type ComponentType, type ReactNode } from 'react'

import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ManagedTranslationField, ManagedTranslationScope } from './ManagedTranslationField'
import { EditingTextField } from './HikeWorkspace/EditingTextField'

import { AccommodationOption } from './AccommodationOption'
import { HikeDates } from './HikeDates'
import { EditorFieldRow, EditorFieldStack } from './EditorFieldRow'
import { formatCountries } from './EntityList/Relations'
import { EditorCollection } from './EditorCollection'
import { Panel } from './EditorPanels'
import { EditorSectionList } from './EditorSections'
import { EditorSection } from './EditorSection'
import { LifecycleStatus } from './LifecycleStatus'
import { MonthField } from './MonthField'
import { EditorActionRow } from './EditorActions'
import { RatingField } from './RatingField'
import { NumberField } from './NumberField'
import { DateTimeField } from './DateTimeField'
import { ReferenceField } from './ReferenceField'
import { editorFieldSections } from '@/admin/editorStructure'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import { fieldApplies, variantApplies, type FieldContext } from '@/admin/fieldConditions'

import {
  orderedFields,
  arrayItemSchema,
  cardTypeLabel,
  fieldLabels,
  fieldWidgets,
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
  path?: string
  issues?: Record<string, string>
  sectionForm?: (
    group: ReturnType<typeof editorFieldSections>[number],
    children: React.ReactNode,
  ) => React.ReactNode

  sections?: ReturnType<typeof editorFieldSections>
  sectionLayout?: (sectionId: string) => FieldLayout | undefined
  layout?: FieldLayout
  captions?: Record<string, string>
  readinessHint?: string
  multilineText?: boolean
  schema: Schema
  context?: FieldContext
  references?: Record<string, ReferenceOptions>
  compact?: boolean
  bare?: boolean
  displayLabel?: string
  showManagedLabel?: boolean
  reference?: string
  value: Json
  baseline?: Json
  onChange: (value: Json) => void
  label: string
  required?: boolean
  mandatory?: boolean
}

export type FieldLayout = (fields: Record<string, ReactNode>) => ReactNode

const collectionAddLabels: Partial<Record<string, string>> = messages.collection.add
const collectionLabels: Partial<Record<string, string>> = messages.collection.fields
const enumLabels: Partial<Record<string, Record<string, string>>> = {
  ...messages.collection.values,
  AccommodationType: messages.overnightTypes,
}

function optionLabel(option: Json, schema: Schema) {
  const value = text(option)
  return (schema.title && enumLabels[schema.title]?.[value]) || value.replaceAll('_', ' ')
}

const missingHelperSx = {
  '& .MuiFormHelperText-root': { color: adminColor('readiness', 'missing') },
}

export function Fields({
  schema,
  path = '',
  issues,
  sectionForm,
  sections,
  sectionLayout,
  layout,
  captions,
  readinessHint = messages.persistence.missing,
  multilineText = false,
  value,
  baseline,
  onChange,
  label,
  displayLabel,
  showManagedLabel,
  reference,
  references,
  required = false,
  mandatory = required,
  compact = false,
  bare = false,
  context,
}: FieldProps) {
  const issue = issues?.[path]
  const readiness = !issue && context?.readinessFields?.includes(path)
  const hint = issue || (readiness ? readinessHint : undefined)
  const field = nonNull(schema)
  const sharedCollection = field.type === 'array' && context?.schema !== 'HikeWrite'
  const root = context ?? { schema: field.title || '', value }
  const [preview, setPreview] = useState(false)
  const managedScope = useContext(ManagedTranslationScope)
  const labelText =
    displayLabel ??
    captions?.[label] ??
    (root.schema === 'HikeWrite' && label === 'status'
      ? messages.entityList.lifecycle
      : fieldLabels[label]) ??
    label.replaceAll('_', ' ')
  const scopedReference = references?.[label]
  const relation = reference || scopedReference?.resource || referenceResources[label]
  if (fieldWidgets[label] === 'months') {
    return (
      <Stack>
        <MonthField value={value} onChange={onChange} />
        {hint && (
          <Typography
            color={readiness ? adminColor('readiness', 'missing') : 'error'}
            variant="body2"
          >
            {hint}
          </Typography>
        )}
      </Stack>
    )
  }
  if (path === 'ratings.' + label && fieldWidgets[label] === 'rating') {
    return (
      <RatingField
        label={labelText}
        value={typeof value === 'number' ? value : null}
        error={Boolean(issue)}
        help={hint}
        onChange={onChange}
      />
    )
  }
  if (relation && field.type !== 'array') {
    return (
      <ReferenceField
        key={`${relation}:${JSON.stringify(scopedReference?.filters || {})}`}
        compact={compact}
        resource={relation}
        filters={scopedReference?.filters}
        disabled={scopedReference?.disabled}
        error={Boolean(issue)}
        helperText={hint || scopedReference?.helperText}
        optionLabel={scopedReference?.optionLabel}
        selectedName={relation === 'regions' ? root.regionNames?.[text(value)] : undefined}
        resolveSelected={scopedReference?.resolveSelected || relation === 'regions'}
        value={value}
        onChange={onChange}
        mandatory={
          required ||
          (root.schema === 'HikeWrite' && ['location_id', 'track_collection_id'].includes(label))
        }
        required={required}
        label={displayLabel || scopedReference?.label || labelText}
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
          <EditorFieldRow>
            <TextField
              select
              label={path.startsWith('cards.') ? messages.hikeEditor.cardType : `${labelText} type`}
              slotProps={{ inputLabel: { required: path.startsWith('cards.') } }}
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
                  {cardTypeLabel(text(option.properties.type.const))}
                </MenuItem>
              ))}
            </TextField>
          </EditorFieldRow>
        )}
        <Fields
          layout={layout}
          captions={captions}
          readinessHint={readinessHint}
          context={root}
          references={references}
          path={path}
          issues={issues}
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
        <EditorSectionList>
          {groups.map((section) => {
            const { group, fields, title, progress, summary, disabled } = section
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
            const sectionContext = { ...root, readinessFields: section.missingFields }
            const layout = sectionLayout?.(section.id)
            const inputs = (
              <>
                <Fields
                  path={single ? single[0] : path}
                  issues={issues}
                  context={sectionContext}
                  layout={layout}
                  captions={captions}
                  readinessHint={readinessHint}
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
                  <HikeDates
                    issues={issues}
                    schema={field}
                    value={value}
                    root={sectionContext}
                    onChange={onChange}
                  />
                )}
              </>
            )
            const dirty =
              baseline !== undefined &&
              group.fields.some((key) => !valuesEqual(current[key], record(baseline)[key]))
            return (
              <EditorSection
                key={group.title}
                sectionId={field.title === root.schema ? group.title : undefined}
                progress={progress}
                summary={summary}
                title={title}
                dirty={!layout && dirty}
                nestedDirty={Boolean(layout) && dirty}
              >
                {sectionForm ? sectionForm(section, inputs) : inputs}
              </EditorSection>
            )
          })}
        </EditorSectionList>
      )
    }
    const controls = orderedFields(field)
      .filter(
        ([key, child]) =>
          resolve(child).const === undefined && fieldApplies(field, key, value, root),
      )
      .map(([key, child]) => {
        const longText = Boolean(layout) && ['introduction', 'aside_text', 'cta_text'].includes(key)
        const nested = Boolean(nonNull(child).properties)
        const collection =
          nonNull(child).type === 'array' &&
          (root.schema !== 'HikeWrite' || fieldWidgets[key] === 'months')
        const control = (
          <Fields
            context={root}
            captions={captions}
            readinessHint={readinessHint}
            compact={Boolean(layout) && key === 'body_markdown'}
            multilineText={longText}
            references={references}
            path={[path, key].filter(Boolean).join('.')}
            issues={issues}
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
              !(
                root.draftStorage &&
                ((root.schema === 'PageWrite' &&
                  (path === 'content' || path.startsWith('content.'))) ||
                  (path === 'english' && key === 'title'))
              ) &&
              field.required?.includes(key) &&
              (label !== 'discovery_bounds' ||
                Object.values(current).some((coordinate) => coordinate != null))
            }
            bare={nested || (bare && orderedFields(field).length === 1)}
          />
        )
        return [
          key,
          <Box
            key={key}
            data-field={[path, key].filter(Boolean).join('.')}
            sx={{
              minWidth: 0,
              ...(root.readinessFields?.includes([path, key].filter(Boolean).join('.')) &&
                !issues?.[[path, key].filter(Boolean).join('.')] &&
                missingHelperSx),
            }}
          >
            {nested ? (
              <EditorFieldStack>
                <Typography component="h3" color="text.secondary">
                  {captions?.[key] ?? fieldLabels[key] ?? key.replaceAll('_', ' ')}
                </Typography>
                {control}
              </EditorFieldStack>
            ) : collection || fieldWidgets[key] === 'months' ? (
              control
            ) : (
              <EditorFieldRow editorial={key.includes('markdown') || longText}>
                {control}
              </EditorFieldRow>
            )}
          </Box>,
        ] as const
      })
    if (layout) {
      return layout(Object.fromEntries(controls))
    }
    const grid = <EditorFieldStack>{controls.map(([, control]) => control)}</EditorFieldStack>
    if (bare) {
      return grid
    }
    return <Panel title={labelText}>{grid}</Panel>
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
    const add = () => {
      if (canAdd) {
        onChange([...current, initialValue(addition)])
      }
    }
    const addLabel = collectionAddLabels[label] ?? messages.add + labelText
    const remove = (index: number) => {
      onChange(current.filter((_, position) => position !== index))
    }
    const itemSchema = nonNull(items)
    function applicable(entry: Json) {
      const selected = itemSchema.oneOf?.find(
        (option) => resolve(resolve(option).properties?.type || {}).const === record(entry).type,
      )
      return !selected || variantApplies(selected, root)
    }
    function itemFields(entry: Json, index: number, itemLabel: string, bareItem = false) {
      return (
        <Fields
          context={root}
          references={references}
          path={[path, index].join('.')}
          issues={issues}
          schema={selectableItems(index)}
          reference={relation}
          value={entry}
          label={itemLabel}
          bare={bareItem}
          compact={bareItem}
          onChange={(next) => {
            onChange(current.map((item, position) => (position === index ? next : item)))
          }}
          required
        />
      )
    }
    const fieldLabel = collectionLabels[label] ?? labelText
    const feedback = hint && (
      <Typography color={readiness ? adminColor('readiness', 'missing') : 'error'} variant="body2">
        {hint}
      </Typography>
    )
    if (sharedCollection) {
      const complex = Boolean(itemSchema.properties || itemSchema.oneOf)
      const entries = current.flatMap((entry, index) => {
        if (!applicable(entry)) {
          return []
        }
        const row = record(entry)
        const name =
          (relation === 'regions'
            ? root.regionNames?.[text(entry)]
            : complex
              ? text(row.name || row.title) || (row.type && cardTypeLabel(text(row.type)))
              : label === 'country_codes' && text(entry)
                ? formatCountries([text(entry)])
                : optionLabel(entry, itemSchema)) || messages.notSpecified
        const entryPath = path + '.' + String(index)
        return [
          {
            index,
            name: text(name),
            dirty: Array.isArray(baseline) && !valuesEqual(entry, baseline[index]),
            invalid: Object.keys(issues ?? {}).some(
              (key) => key === entryPath || key.startsWith(entryPath + '.'),
            ),
            fields: itemFields(entry, index, fieldLabel, true),
          },
        ]
      })
      return (
        <Stack gap={1} data-field={path}>
          {!bare && !complex && (
            <Typography component="h3" variant="subtitle1">
              {labelText}
            </Typography>
          )}
          {feedback}
          <EditorCollection
            path={path}
            title={labelText}
            addLabel={addLabel}
            canAdd={canAdd}
            entries={entries}
            complex={complex}
            onAdd={() => {
              add()
              return current.length
            }}
            onRemove={remove}
          />
        </Stack>
      )
    }
    return (
      <Stack spacing={2} data-field={path}>
        {!bare && <Typography component="h3">{labelText}</Typography>}
        {feedback}
        {current.map(
          (entry, index) =>
            applicable(entry) && (
              <Stack key={index} spacing={1} data-field={[path, index].join('.')}>
                {itemFields(entry, index, fieldLabel + ' ' + text(index + 1))}
                <Button
                  color="error"
                  variant="outlined"
                  onClick={() => {
                    remove(index)
                  }}
                >
                  {messages.remove}
                </Button>
              </Stack>
            ),
        )}
        {!canAdd && (
          <Typography variant="caption" color="text.secondary">
            {messages.persistence.addLimit}
          </Typography>
        )}
        <Stack direction="row">
          <Button variant="outlined" disabled={!canAdd} onClick={add}>
            {addLabel}
          </Button>
        </Stack>
      </Stack>
    )
  }
  const enumValues = field.enum || (field.type === 'boolean' ? [true, false] : undefined)
  if (enumValues) {
    const Option = field.title ? enumOptionRenderers[field.title] : undefined

    return (
      <TextField
        select
        error={Boolean(issue)}
        sx={readiness ? missingHelperSx : undefined}
        helperText={hint}
        label={labelText}
        slotProps={{
          inputLabel: {
            required: mandatory,
          },
        }}
        required={required}
        value={value === null ? '' : text(value)}
        onChange={(event) => {
          onChange(enumValues.find((option) => text(option) === event.target.value) ?? null)
        }}
      >
        {!required && resolve(schema).anyOf?.some((option) => resolve(option).type === 'null') && (
          <MenuItem value="">{messages.notSpecified}</MenuItem>
        )}
        {enumValues.map((option) => (
          <MenuItem
            key={text(option)}
            value={text(option)}
            disabled={label === 'status' && option === 'ongoing' && root.ongoingUnavailable}
          >
            {compact && bare && root.schema === 'HikeWrite' && label === 'status' ? (
              <LifecycleStatus status={option} />
            ) : Option ? (
              <Option value={text(option)} />
            ) : (
              optionLabel(option, field)
            )}
          </MenuItem>
        ))}
      </TextField>
    )
  }
  if (field.format === 'date-time') {
    return (
      <DateTimeField
        message={issue}
        mandatory={mandatory}
        hint={readiness ? readinessHint : undefined}
        onMalformed={onChange}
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
  const multiline = multilineText || markdown || label.includes('note') || label === 'description'
  if (field.type === 'number' || field.type === 'integer') {
    return (
      <NumberField
        mandatory={mandatory}
        value={value}
        onChange={onChange}
        required={required}
        label={labelText}
        error={issue}
        help={readiness ? readinessHint : resolve(schema).description || field.description}
        min={field.minimum}
        max={field.maximum}
        integer={field.type === 'integer'}
      />
    )
  }
  const empty =
    field.type === 'string' &&
    (required ||
      path.startsWith('content.') ||
      path === 'english.title' ||
      path === 'english.summary_markdown')
      ? ''
      : null
  const managedField = resolve(schema)['x-managed-translation']
  const managed = Boolean(managedScope?.id && managedField)
  const control = (
    <Stack spacing={1} sx={managed ? { width: '100%', minWidth: 0 } : undefined}>
      <EditingTextField
        label={managed ? undefined : labelText}
        required={required}
        value={value ?? ''}
        error={Boolean(issue)}
        sx={root.schema === 'HikeWrite' && readiness ? missingHelperSx : undefined}
        helperText={hint || resolve(schema).description || field.description}
        multiline={multiline}
        minRows={
          markdown
            ? compact && ['description_markdown', 'body_markdown'].includes(label)
              ? 8
              : 4
            : multilineText
              ? 3
              : undefined
        }
        maxRows={compact && markdown ? 15 : undefined}
        type={
          root.schema === 'HikeWrite' && field.format === 'uri'
            ? 'url'
            : field.format === 'date'
              ? 'date'
              : 'text'
        }
        slotProps={{
          inputLabel: {
            shrink: true,
            required: mandatory,
          },
          htmlInput: {
            'aria-label': managed ? `${labelText} · ${messages.galleryLanguages.en}` : undefined,
            lang: managed ? 'en' : undefined,
            min: field.minimum,
            max: field.maximum,
            minLength: field.minLength,
            maxLength: field.maxLength,
          },
        }}
        onChange={(event) => {
          onChange(event.target.value === '' ? empty : event.target.value)
        }}
      />
      {markdown && (
        <>
          <EditorActionRow inline align="input">
            <Button
              variant="outlined"
              onClick={() => {
                setPreview(!preview)
              }}
            >
              {preview ? messages.hidePreview : messages.previewMarkdown}
            </Button>
          </EditorActionRow>
          {preview && (
            <Box sx={{ overflowWrap: 'anywhere', '& p + p': { mt: 2 } }}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{text(value || '')}</ReactMarkdown>
            </Box>
          )}
        </>
      )}
    </Stack>
  )
  if (!managed || !managedScope || !managedField) {
    return control
  }
  const key = managedField.field_type
  return (
    <ManagedTranslationField
      key={`${managedScope.id}:${key}`}
      id={managedScope.id}
      field={key}
      label={labelText}
      editor={control}
      sourceValue={text(value)}
      long={multiline}
      maxLength={managedField.max_length ?? undefined}
      showLabel={showManagedLabel}
    />
  )
}
