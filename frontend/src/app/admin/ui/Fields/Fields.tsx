'use client'

import { memo, useContext, type ComponentType, type ReactNode } from 'react'

import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { EntityTagsPanel } from '../Tags/TagSelector/TagSelector'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
} from '../ManagedTranslationField/ManagedTranslationField'
import { EditingTextField, type EditingTextFieldProps } from '../EditingTextField/EditingTextField'

import { AccommodationOption } from '../AccommodationOption/AccommodationOption'
import { HikeDates } from '../HikeDates/HikeDates'
import { EditorFieldRow, EditorFieldStack } from '../EditorFieldRow/EditorFieldRow'
import { formatCountries } from '../EntityList/Relations/Relations'
import { EditorCollection } from '../EditorCollection/EditorCollection'
import { Panel } from '../EditorPanels/EditorPanels'
import { EditorSectionList } from '../EditorSections/EditorSections'
import { EditorSection } from '../EditorSection/EditorSection'
import { LifecycleStatus } from '../LifecycleStatus/LifecycleStatus'
import { useEditorEvent } from '../useEditorEvent'
import { MonthField } from '../MonthField/MonthField'
import { RatingField } from '../RatingField/RatingField'
import { NumberField } from '../NumberField'
import { DateTimeField } from '../DateTimeField'
import { ReferenceField } from '../ReferenceField/ReferenceField'
import styles from './Fields.module.scss'
import { compareWaterSources } from '@/hiking/presentation'
import { waterIcons } from '@/icons/hiking'
import { EDITORIAL_SOURCE_LOCALE } from '@/admin/locales'
import { editorFieldSections } from '@/admin/editorStructure'
import { adminColor } from '@/admin/palette'
import { fieldChange } from '@/admin/persistence'
import { isMarkdownField } from '@/admin/managedTranslations'
import messages from '@/admin/messages/en.json'
import { fieldApplies, variantApplies, type FieldContext } from '@/admin/fieldConditions'

import {
  orderedFields,
  arrayItemSchema,
  cardTypeLabel,
  adminFieldLabel,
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
  WaterSourceType({ value }) {
    const source = value as keyof typeof waterIcons
    const Icon = waterIcons[source]

    return (
      <Stack component="span" direction="row" sx={{ alignItems: 'center' }} spacing={1}>
        <Icon aria-hidden="true" size="1em" />
        <span>{messages.collection.values.WaterSourceType[source]}</span>
      </Stack>
    )
  },
}

interface FieldProps {
  disabled?: boolean
  path?: string
  issues?: Record<string, string>
  sectionForm?: (
    group: ReturnType<typeof editorFieldSections>[number],
    children: React.ReactNode,
  ) => React.ReactNode

  pendingSection?: string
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

function isMultilineText(label: string, multiline: boolean, schema: Schema) {
  return (
    resolve(schema)['x-managed-translation']?.long ??
    (multiline || isMarkdownField(label) || label.includes('note') || label === 'description')
  )
}

export function Fields({
  schema,
  path = '',
  issues,
  sectionForm,
  sections,
  sectionLayout,
  pendingSection,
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
  disabled,
}: FieldProps) {
  const issue = issues?.[path]
  const readiness = !issue && context?.readinessFields?.includes(path)
  const hint = issue || (readiness ? readinessHint : undefined)
  const field = nonNull(schema)
  const sharedCollection = field.type === 'array' && context?.schema !== 'HikeWrite'
  const root = context ?? { schema: field.title || '', value }
  const changeScalar = useEditorEvent(onChange)
  const labelText =
    displayLabel ??
    captions?.[label] ??
    (root.schema === 'HikeWrite' && label === 'status'
      ? messages.entityList.lifecycle
      : adminFieldLabel(label))
  const scopedReference = references?.[label]
  const relation = reference || scopedReference?.resource || referenceResources[label]
  const scalar = (
    <Box className={styles.change} {...fieldChange(value, baseline)}>
      <ScalarField
        schema={schema}
        disabled={disabled}
        label={label}
        path={path}
        labelText={labelText}
        hint={hint}
        issue={issue}
        readiness={readiness}
        readinessHint={readinessHint}
        rootSchema={root.schema}
        ongoingUnavailable={root.ongoingUnavailable || root.published === false}
        initialHikeStatus={root.initialStatus}
        hikeZone={
          typeof record(root.value).time_zone === 'string'
            ? text(record(root.value).time_zone)
            : undefined
        }
        referenceLabel={displayLabel || scopedReference?.label || labelText}
        scopedReference={scopedReference}
        relation={relation}
        value={value}
        baseline={baseline}
        required={required}
        mandatory={mandatory}
        compact={compact}
        bare={bare}
        multilineText={multilineText}
        showManagedLabel={showManagedLabel}
        onChange={changeScalar}
      />
    </Box>
  )
  if (label === 'tag_ids') {
    let entity: 'hike' | 'hiking_area' | 'trail'
    if (root.schema === 'HikeWrite') {
      entity = 'hike'
    } else if (record(root.value).kind === 'area') {
      entity = 'hiking_area'
    } else {
      entity = 'trail'
    }

    return (
      <EntityTagsPanel
        entity={entity}
        value={Array.isArray(value) ? value.map((id) => text(id)) : []}
        dirty={baseline === undefined ? undefined : !valuesEqual(value, baseline)}
        onChange={changeScalar}
        error={hint}
      />
    )
  }
  if ((relation && field.type !== 'array') || fieldWidgets[label] === 'months') {
    return scalar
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
    const typeRequired = options.length > 1 && (selected.required?.includes('type') ?? false)

    return (
      <EditorFieldStack>
        {options.length > 1 && (
          <EditorFieldRow>
            <TextField
              select
              label={path.startsWith('cards.') ? messages.hikeEditor.cardType : `${labelText} type`}
              slotProps={{
                inputLabel: { required: typeRequired },
                select: { SelectDisplayProps: { 'aria-required': typeRequired || undefined } },
              }}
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
      </EditorFieldStack>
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
                  label={title}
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
                required={section.required}
                translationsMissing={section.translationsMissing}
                summary={summary}
                title={title}
                dirty={!layout && dirty}
                nestedDirty={(Boolean(layout) && dirty) || pendingSection === section.id}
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
        const longText = ['introduction', 'aside_text', 'cta_text'].includes(key)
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
              onChange(updated)
            }}
            label={key}
            required={
              !(
                root.draftStorage &&
                ((root.schema === 'PageWrite' &&
                  (path === 'content' || path.startsWith('content.'))) ||
                  (path === 'source' && key === 'title'))
              ) && field.required?.includes(key)
            }
            bare={nested || (bare && orderedFields(field).length === 1)}
          />
        )

        return [
          key,
          <Box
            key={key}
            data-field={[path, key].filter(Boolean).join('.')}
            className={styles.field}
            data-missing-helper={
              (root.readinessFields?.includes([path, key].filter(Boolean).join('.')) &&
                !issues?.[[path, key].filter(Boolean).join('.')]) ||
              undefined
            }
          >
            {nested ? (
              <EditorFieldStack>
                <Typography component="h3" color="textSecondary">
                  {captions?.[key] ?? adminFieldLabel(key)}
                </Typography>
                {control}
              </EditorFieldStack>
            ) : collection || fieldWidgets[key] === 'months' ? (
              control
            ) : (
              <EditorFieldRow editorial={isMultilineText(key, longText, child)}>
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
      <Typography
        sx={{ color: readiness ? adminColor('readiness', 'missing') : 'error.main' }}
        variant="body2"
      >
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

        let entryName
        if (complex) {
          entryName = text(row.name || row.title) || (row.type && cardTypeLabel(text(row.type)))
        } else if (label === 'country_codes' && text(entry)) {
          entryName = formatCountries([text(entry)])
        } else {
          entryName = optionLabel(entry, itemSchema)
        }

        const name = entryName || messages.notSpecified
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

      if (itemSchema.title === 'WaterSourceType') {
        entries.sort((a, b) => compareWaterSources(current[a.index], current[b.index]))
      }

      return (
        <Stack data-field={path} className={styles.fieldset}>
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
          <Typography variant="caption" color="textSecondary">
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

  return scalar
}

function ScalarFieldControl({
  schema,
  disabled,
  label,
  path,
  labelText,
  hint,
  issue,
  readiness,
  readinessHint,
  rootSchema,
  ongoingUnavailable,
  initialHikeStatus,
  hikeZone,
  referenceLabel,
  scopedReference,
  relation,
  value,
  baseline,
  required,
  mandatory,
  compact,
  bare,
  multilineText,
  showManagedLabel,
  onChange,
}: {
  schema: Schema
  label: string
  path: string
  labelText: string
  disabled?: boolean
  hint?: string
  issue?: string
  readiness?: boolean
  readinessHint: string
  rootSchema: string
  ongoingUnavailable?: boolean
  initialHikeStatus?: Json
  hikeZone?: string
  referenceLabel: string
  scopedReference?: ReferenceOptions
  relation?: string
  value: Json
  baseline?: Json
  required: boolean
  mandatory: boolean
  compact: boolean
  bare: boolean
  multilineText: boolean
  showManagedLabel?: boolean
  onChange: (value: Json) => void
}) {
  const field = nonNull(schema)
  const managedScope = useContext(ManagedTranslationScope)
  if (fieldWidgets[label] === 'months') {
    return <MonthField value={value} error={issue} onChange={onChange} />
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
        resource={relation}
        plainIndicators={label === 'main_template_id'}
        placeholder={label === 'main_template_id' ? messages.geometry.searchTemplates : undefined}
        filters={scopedReference?.filters}
        disabled={scopedReference?.disabled}
        error={Boolean(issue)}
        missing={readiness}
        helperText={hint || scopedReference?.helperText}
        optionLabel={scopedReference?.optionLabel}
        resolveSelected={scopedReference?.resolveSelected}
        value={value}
        onChange={onChange}
        mandatory={
          required ||
          (rootSchema === 'HikeWrite' && ['location_id', 'track_collection_id'].includes(label))
        }
        required={required}
        label={referenceLabel}
      />
    )
  }
  const enumValues =
    field.title === 'WaterSourceType'
      ? field.enum?.toSorted(compareWaterSources)
      : field.enum || (field.type === 'boolean' ? [true, false] : undefined)
  if (enumValues) {
    const Option = field.title ? enumOptionRenderers[field.title] : undefined

    return (
      <TextField
        select
        error={Boolean(issue)}
        data-admin-field-missing={readiness || undefined}
        className={readiness ? styles.missing : undefined}
        helperText={hint}
        label={labelText}
        slotProps={{
          inputLabel: {
            required: mandatory,
          },
          select: { SelectDisplayProps: { 'aria-required': mandatory || required || undefined } },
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
            disabled={
              label === 'status' &&
              ((option === 'planned' &&
                Boolean(initialHikeStatus) &&
                initialHikeStatus !== 'planned') ||
                (option === 'ongoing' &&
                  (ongoingUnavailable ||
                    initialHikeStatus === 'completed' ||
                    initialHikeStatus === 'aborted')))
            }
          >
            {compact && bare && rootSchema === 'HikeWrite' && label === 'status' ? (
              <LifecycleStatus status={option} presentation="field" />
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
        hikeZone={hikeZone}
        value={typeof value === 'string' ? value : null}
        original={typeof baseline === 'string' ? baseline : null}
        label={labelText}
        required={required}
        onChange={onChange}
      />
    )
  }
  const markdown = isMarkdownField(label)
  const multiline = isMultilineText(label, multilineText, schema)
  if (field.type === 'number' || field.type === 'integer') {
    return (
      <NumberField
        disabled={disabled}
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
        reportSameValue={rootSchema === 'HikeWrite' && path === 'distance_km'}
      />
    )
  }
  const empty =
    field.type === 'string' &&
    (required ||
      path.startsWith('content.') ||
      path === 'source.title' ||
      path === 'source.summary_markdown')
      ? ''
      : null
  const managedField = resolve(schema)['x-managed-translation']
  const managed = Boolean(managedScope?.id && managedField)

  let minimumRows
  if (markdown) {
    if (compact && ['description_markdown', 'body_markdown'].includes(label)) {
      minimumRows = 8
    } else {
      minimumRows = 4
    }
  } else if (multilineText) {
    minimumRows = 3
  }

  let inputType
  if (rootSchema === 'HikeWrite' && field.format === 'uri') {
    inputType = 'url'
  } else if (field.format === 'date') {
    inputType = 'date'
  } else {
    inputType = 'text'
  }

  const editor: EditingTextFieldProps = {
    fullWidth: markdown,
    label: managed ? undefined : labelText,
    disabled,
    required,
    value: value ?? '',
    error: Boolean(issue),
    'data-admin-field-missing': readiness || undefined,
    className: rootSchema === 'HikeWrite' && readiness ? styles.missing : undefined,
    helperText: hint || resolve(schema).description || field.description,
    multiline,
    markdown,
    minRows: minimumRows,
    maxRows: compact && markdown ? 15 : undefined,
    type: inputType,
    slotProps: {
      inputLabel: {
        shrink: true,
        required: mandatory,
      },
      htmlInput: {
        'aria-label': managed
          ? `${labelText} · ${messages.galleryLanguages[EDITORIAL_SOURCE_LOCALE]}`
          : undefined,
        'aria-required': mandatory || required || undefined,
        lang: managed ? EDITORIAL_SOURCE_LOCALE : undefined,
        min: field.minimum,
        max: field.maximum,
        minLength: field.minLength,
        maxLength: field.maxLength,
      },
    },
    onChange: (event) => {
      onChange(event.target.value === '' ? empty : event.target.value)
    },
  }
  if (!managed || !managedScope || !managedField) {
    return <EditingTextField {...editor} />
  }
  const key = managedField.field_type

  return (
    <ManagedTranslationField
      key={`${managedScope.id}:${key}`}
      id={managedScope.id}
      field={key}
      label={labelText}
      editor={{ ...editor, value: text(value) }}
      long={multiline}
      requiredLabel={mandatory}
      maxLength={managedField.max_length ?? undefined}
      showLabel={showManagedLabel}
    />
  )
}

function sameScalarField(
  previous: Parameters<typeof ScalarFieldControl>[0],
  next: Parameters<typeof ScalarFieldControl>[0],
) {
  const { scopedReference: oldReference, ...oldField } = previous
  const { scopedReference, ...field } = next
  const sameReference =
    oldReference === scopedReference ||
    (oldReference !== undefined &&
      scopedReference !== undefined &&
      Object.entries(scopedReference).every(([key, value]) =>
        key === 'filters'
          ? valuesEqual(oldReference.filters, scopedReference.filters)
          : oldReference[key as keyof ReferenceOptions] === value,
      ))

  return (
    sameReference &&
    (Object.keys(field) as (keyof typeof field)[]).every((key) => oldField[key] === field[key])
  )
}

const ScalarField = memo(ScalarFieldControl, sameScalarField)
