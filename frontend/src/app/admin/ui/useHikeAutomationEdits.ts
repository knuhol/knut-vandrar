import { useState } from 'react'
import { api } from '@/admin/client'
import { protectEditedAutomation, type WandAction } from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'
import { changes, withField, type Change } from '@/admin/persistence'
import { record, text, valuesEqual, type Json } from '@/admin/resources'

type Preview = {
  action: WandAction
  baseline: Json
  group: Json
  fields: Record<string, Json>
  baselineValues: Record<string, Json>
}

export function useHikeAutomationEdits(
  id: string,
  source: Record<string, Json>,
  baseline: Json,
  value: Json,
  sameManualDistance: boolean,
) {
  const [pending, setPending] = useState<Record<string, Preview>>({})
  const [previewing, setPreviewing] = useState('')
  const savedGroups = record(source.automation)
  const editedFields = changes(baseline, value).map(({ path }) => path.join('.'))
  if (sameManualDistance) {
    editedFields.push('distance_km')
  }
  const groups = protectEditedAutomation(savedGroups, editedFields)
  let displayed = value
  const dirtyFields = new Set<string>(sameManualDistance ? ['distance_km'] : [])
  for (const [name, preview] of Object.entries(pending)) {
    groups[name] = preview.group
    for (const [field, next] of Object.entries(preview.fields)) {
      dirtyFields.add(field)
      displayed = withField(displayed, [field], next)
    }
  }
  if (previewing) {
    for (const field of groupFields(savedGroups[previewing])) {
      dirtyFields.add(field)
    }
  }
  function forFields(fields: string[]) {
    return Object.fromEntries(
      Object.entries(pending).filter(([, preview]) =>
        Object.keys(preview.fields).some((field) => fields.includes(field)),
      ),
    )
  }
  function ignorePreviewFields(scoped: Change[], selected: Record<string, Preview>) {
    return scoped.filter(
      ({ path }) =>
        !Object.values(selected).some((preview) => Object.hasOwn(preview.fields, path[0])),
    )
  }
  function command(selected: Record<string, Preview>) {
    if (Object.keys(selected).length === 0) {
      return undefined
    }
    for (const [name, preview] of Object.entries(selected)) {
      if (
        !valuesEqual(savedGroups[name], preview.baseline) ||
        Object.entries(preview.baselineValues).some(
          ([field, value]) => !valuesEqual(source[field] ?? null, value),
        )
      ) {
        throw new Error(messages.persistence.changed)
      }
    }

    return {
      expected: text(source.publication_revision),
      choices: Object.fromEntries(
        Object.entries(selected).map(([name, preview]) => [name, preview.action]),
      ),
    }
  }
  function acknowledge(selected: Record<string, Preview>) {
    if (Object.keys(selected).length === 0) {
      return
    }
    setPending((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([name, preview]) => selected[name] !== preview),
      ),
    )
  }
  async function stage(name: string, action: WandAction, selected: Record<string, Preview>) {
    const saved = savedGroups[name]
    if (
      Object.hasOwn(selected, name) &&
      'enabled' in action &&
      action.enabled === record(saved).enabled
    ) {
      acknowledge({ [name]: selected[name] })
      return
    }
    setPreviewing(name)
    try {
      const response = record(
        await api(`hikes/${id}/automation/preview`, 'POST', {
          expected: text(source.publication_revision),
          choices: {
            ...Object.fromEntries(
              Object.entries(selected).map(([key, preview]) => [key, preview.action]),
            ),
            [name]: action,
          },
        }),
      )
      const previewGroups = record(response.automation)
      const previewValues = record(response.values)
      const names = [...new Set([...Object.keys(selected), name])]
      const preview = Object.fromEntries(
        names.map((key) => [
          key,
          {
            action: key === name ? action : selected[key].action,
            baseline: savedGroups[key],
            baselineValues: Object.fromEntries(
              groupFields(savedGroups[key]).map((field) => [field, source[field] ?? null]),
            ),
            group: previewGroups[key],
            fields: Object.fromEntries(
              groupFields(savedGroups[key]).map((field) => [field, previewValues[field] ?? null]),
            ),
          },
        ]),
      )
      setPending((current) => ({ ...current, ...preview }))
    } finally {
      setPreviewing('')
    }
  }

  return {
    acknowledge,
    command,
    dirtyFields,
    displayed,
    forFields,
    groups,
    ignorePreviewFields,
    pending,
    previewing,
    stage,
  }
}

function groupFields(group: Json) {
  const { fields } = record(group)
  return Array.isArray(fields) ? fields.map((field) => text(field)) : []
}
