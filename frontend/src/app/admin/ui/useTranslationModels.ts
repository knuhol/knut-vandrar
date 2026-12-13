import type { FromSchema } from 'fets'

import { useEditorRead } from './useEditorRead'
import { api } from '@/admin/client'
import { translationMessages as m, type TranslationSchema } from '@/admin/managedTranslations'

type Catalog = FromSchema<TranslationSchema['ModelCatalog']>
type Model = Catalog['models'][number]

const errors = {
  missing_key: m.modelListMissingKey,
  authentication: m.modelListAuthentication,
  provider: m.modelListFailed,
}
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })

async function loadModels(signal: AbortSignal) {
  return (await api('translations/models', 'GET', undefined, signal)) as unknown as Catalog
}

export function useTranslationModels() {
  const result = useEditorRead(loadModels)
  return {
    ...result,
    error: result.error || (result.data?.error ? errors[result.data.error] : undefined),
  }
}

export function selectableModel(model: Model) {
  return model.compatible && model.available === true && !model.shutdown_date
}

export function modelWarnings(model?: Model) {
  if (!model) {
    return []
  }
  const warnings = []
  if (model.shutdown_date) {
    const retired = Date.parse(model.shutdown_date) <= Date.now()
    const warning = retired ? m.modelRetired : m.modelDeprecated
    warnings.push(warning.replace('{date}', dateFormat.format(new Date(model.shutdown_date))))
    if (retired) {
      return warnings
    }
  }
  if (model.available === false) {
    warnings.push(m.modelUnavailable)
  } else if (!model.compatible) {
    warnings.push(m.modelUnsupported)
  }

  return warnings
}
