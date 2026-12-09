import type {
  BaseRecord,
  DataProvider,
  GetListParams,
  GetOneParams,
  CreateParams,
  UpdateParams,
  DeleteOneParams,
} from '@refinedev/core'

import messages from './messages/en.json'
import { record, text, type Json } from './resources'

function validationMessage(path: string[], item: Record<string, Json>) {
  const key = path.at(-1) ?? ''
  const type = text(item.type)
  const context = record(item.ctx)
  const labels = messages.validation
  if (type === 'missing' || (type === 'string_too_short' && context.min_length === 1)) {
    return messages.persistence.required
  }
  if (['greater_than_equal', 'less_than_equal', 'greater_than', 'less_than'].includes(type)) {
    if (key.includes('longitude')) {
      return labels.longitude
    }
    if (key.includes('latitude')) {
      return labels.latitude
    }
    const limit = context.ge ?? context.le ?? context.gt ?? context.lt
    return (
      type === 'greater_than_equal'
        ? labels.minimum
        : type === 'less_than_equal'
          ? labels.maximum
          : type === 'greater_than'
            ? labels.above
            : labels.below
    ).replace('{limit}', text(limit))
  }
  if (key === 'time_zone') {
    return messages.persistence.zone
  }
  if (type.startsWith('datetime')) {
    return messages.persistence.time
  }
  if (type.startsWith('date_')) {
    return messages.persistence.date
  }
  if (type.startsWith('uuid') || type === 'enum' || type === 'literal_error') {
    return labels.option
  }
  if (type === 'string_too_long') {
    return labels.length.replace('{limit}', text(context.max_length))
  }
  if (type.includes('int_') || type.includes('float_') || type === 'finite_number') {
    return messages.persistence.invalidNumber
  }
  if (type && type !== 'value_error') {
    return labels.invalid
  }
  return text(item.msg).replace(/^Value error,\s*/i, '')
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public issues: { path: string[]; message: string; current?: Json }[] = [],
    public detail?: Json,
  ) {
    super(message)
  }
}

export function imageValidationError(error: unknown): string | undefined {
  return error instanceof ApiError && [413, 415, 422].includes(error.status)
    ? error.message
    : undefined
}

export async function api(
  path: string,
  method = 'GET',
  body?: Json | File,
  signal?: AbortSignal,
): Promise<Json> {
  let response: Response
  try {
    response = await fetch(`/api/admin/backend/${path}`, {
      method,
      signal,
      headers:
        body instanceof File
          ? { 'Content-Type': 'application/octet-stream' }
          : { 'Content-Type': 'application/json' },
      body: body instanceof File ? body : body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }
    throw new ApiError(messages.apiErrors.network, 0)
  }

  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('admin-session-expired'))
  }
  if (response.ok && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('admin-session-restored'))
  }
  if (response.status === 204) {
    return null
  }
  const value = (await response.json().catch(() => undefined)) as Json | undefined
  if (response.ok) {
    if (value === undefined) {
      throw new ApiError(messages.apiErrors.unexpectedResponse, response.status)
    }
    return value
  }

  if (response.status === 500) {
    throw new ApiError(messages.apiErrors.server, response.status)
  }

  const detail =
    typeof value === 'object' && value !== null && !Array.isArray(value) ? value.detail : null
  const issues = Array.isArray(detail)
    ? detail.flatMap((item) => {
        if (
          !item ||
          typeof item !== 'object' ||
          Array.isArray(item) ||
          !Array.isArray(item.loc) ||
          typeof item.msg !== 'string'
        ) {
          return []
        }
        const path = item.loc.filter((key, index) => index !== 0 || key !== 'body').map(String)
        const affected = record(record(item.ctx).error).field
        if (typeof affected === 'string') {
          path.push(affected)
        }
        return [
          {
            path,
            message: validationMessage(path, item),
            ...('current' in item ? { current: item.current } : {}),
          },
        ]
      })
    : []
  const message =
    Array.isArray(detail) && detail.every((item) => typeof item === 'string')
      ? detail.map((item) => `• ${item}`).join('\n')
      : typeof detail === 'string'
        ? detail
        : issues.length > 0
          ? issues.map((issue) => issue.message).join('\n')
          : text(record(detail).message) ||
            text(
              value && typeof value === 'object' && !Array.isArray(value) ? value.error : null,
            ) ||
            (response.status === 413
              ? messages.apiErrors.oversized
              : [502, 503, 504].includes(response.status)
                ? messages.apiErrors.unavailable
                : response.status >= 500
                  ? messages.apiErrors.server
                  : messages.apiErrors.rejected.replace('{status}', String(response.status)))
  if (
    response.status === 412 &&
    typeof window !== 'undefined' &&
    path.includes('draft_owner=') &&
    record(detail).code === 'context_changed' &&
    !record(detail).field
  ) {
    window.dispatchEvent(new Event('admin-draft-owner-changed'))
  }
  throw new ApiError(
    response.status === 412 ? messages.persistence.changed : message,
    response.status,
    issues,
    detail,
  )
}

export const dataProvider: DataProvider = {
  getApiUrl: () => '/api/admin/backend',
  getList: async <TData extends BaseRecord>({
    resource,
    pagination,
    filters,
    meta,
  }: GetListParams) => {
    const signal: unknown = meta?.signal
    const pageSize = pagination?.pageSize || 10
    const current = pagination?.currentPage || 1
    const query = new URLSearchParams({
      locale: 'en',
      limit: String(pageSize),
      offset: String((current - 1) * pageSize),
    })
    for (const filter of filters || []) {
      if ('field' in filter && filter.operator === 'eq') {
        query.set(filter.field, text(filter.value))
      }
    }
    const value = (await api(
      `${resource}?${query.toString()}`,
      'GET',
      undefined,
      signal instanceof AbortSignal ? signal : undefined,
    )) as {
      items: BaseRecord[]
      total: number
    }
    return { data: value.items as TData[], total: value.total }
  },
  getOne: async <TData extends BaseRecord>({ resource, id }: GetOneParams) => ({
    data: (await api(`${resource}/${String(id)}?locale=en`)) as TData,
  }),
  create: async <TData extends BaseRecord, TVariables>({
    resource,
    variables,
  }: CreateParams<TVariables>) => ({
    data: (await api(resource, 'POST', variables as Json)) as TData,
  }),
  update: async <TData extends BaseRecord, TVariables>({
    resource,
    id,
    variables,
  }: UpdateParams<TVariables>) => ({
    data: (await api(`${resource}/${String(id)}`, 'PUT', variables as Json)) as TData,
  }),
  deleteOne: async <TData extends BaseRecord, TVariables>({
    resource,
    id,
  }: DeleteOneParams<TVariables>) => ({
    data: (await api(`${resource}/${String(id)}`, 'DELETE')) as TData,
  }),
}
