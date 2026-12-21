import { record, valuesEqual, type Json } from './resources'

export const AUTOSAVE_DELAY_MS = 800

export type Change = {
  path: string[]
  before: Json
  value: Json
}

function object(value: Json): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function changes(before: Json, value: Json, path: string[] = []): Change[] {
  if (valuesEqual(before, value)) {
    return []
  }
  if (object(before) && object(value) && before.type === value.type) {
    return [...new Set([...Object.keys(before), ...Object.keys(value)])].flatMap((key) =>
      changes(before[key] ?? null, value[key] ?? null, [...path, key]),
    )
  }

  return [{ path, before, value }]
}

export function fieldAt(value: Json, path: string[]) {
  return path.reduce<Json>(
    (parent, key) => (Array.isArray(parent) ? parent[Number(key)] : record(parent)[key]) ?? null,
    value,
  )
}

export function ownsField(fields: string[], path: string[]) {
  const name = path.join('.')
  return fields.some(
    (field) => field === name || name.startsWith(field + '.') || field.startsWith(name + '.'),
  )
}

export function withField(value: Json, path: string[], next: Json): Json {
  const [key, ...rest] = path
  return path.length === 0
    ? next
    : { ...record(value), [key]: withField(record(value)[key] ?? null, rest, next) }
}

/** Apply canonical fields while retaining input typed after submission. */
export function acknowledgedFields<T extends Record<string, Json>>(
  submitted: T,
  current: T,
  saved: T,
): T {
  return {
    ...saved,
    ...Object.fromEntries(
      Object.entries(current).filter(([key, value]) => !valuesEqual(value, submitted[key])),
    ),
  }
}

export interface EditState {
  baseline: Json
  value: Json
  conflicts: string[][]
  explicitPaths?: string[][]
}

export function fieldChange(value: Json | undefined, baseline: Json | undefined) {
  return {
    'data-admin-field-dirty':
      (baseline !== undefined && !valuesEqual(value, baseline)) || undefined,
  }
}

export function reconcile(state: EditState, saved: Json, sent: Change[] = []): EditState {
  // Compare unsent work with a snapshot that includes exactly the acknowledged submission.
  const expected = sent.reduce(
    (base, edit) => withField(base, edit.path, edit.value),
    state.baseline,
  )
  const explicitPaths = state.explicitPaths?.filter(
    (path) => !sent.some((edit) => valuesEqual(edit.path, path)),
  )
  let value = saved
  const conflicts: string[][] = []
  function merge(base: Json, local: Json, remote: Json, path: string[]) {
    const explicit = explicitPaths?.some((target) =>
      path.every((part, index) => part === target[index]),
    )
    if ((!explicit && valuesEqual(local, base)) || valuesEqual(local, remote)) {
      return
    }
    if (
      object(base) &&
      object(local) &&
      object(remote) &&
      base.type === local.type &&
      base.type === remote.type
    ) {
      for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
        merge(base[key] ?? null, local[key] ?? null, remote[key] ?? null, [...path, key])
      }
      return
    }
    value = withField(value, path, local)
    const alreadyConflicted = state.conflicts.some((previous) => valuesEqual(previous, path))
    const acknowledged = sent.some((edit) => edit.path.every((part, index) => part === path[index]))
    if (alreadyConflicted || (!acknowledged && !valuesEqual(base, remote))) {
      conflicts.push(path)
    }
  }
  merge(expected, state.value, saved, [])

  return { baseline: saved, value, conflicts, ...(explicitPaths?.length && { explicitPaths }) }
}
