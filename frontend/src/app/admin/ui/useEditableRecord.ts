import { useCallback, useState } from 'react'
import { fieldAt, reconcile, withField, type Change, type EditState } from '@/admin/persistence'
import { valuesEqual, type Json } from '@/admin/resources'

export function useEditableRecord(initial: () => Json) {
  const [state, setState] = useState<EditState>(() => {
    const baseline = initial()
    return { baseline, value: baseline, conflicts: [] }
  })
  const edit = useCallback((value: Json) => {
    setState((current) => ({
      ...current,
      value,
      conflicts: current.conflicts.filter(
        (path) => !valuesEqual(fieldAt(value, path), fieldAt(current.baseline, path)),
      ),
    }))
  }, [])
  const accept = useCallback((saved: Json, sent?: Change[]) => {
    setState((current) => reconcile(current, saved, sent))
  }, [])
  function resolve(path: string[], useSaved: boolean) {
    setState((current) => ({
      ...current,
      value: useSaved
        ? withField(current.value, path, fieldAt(current.baseline, path))
        : current.value,
      conflicts: current.conflicts.filter((other) => !valuesEqual(other, path)),
    }))
  }
  function reset(value: Json) {
    setState({ baseline: value, value, conflicts: [] })
  }
  return { ...state, edit, accept, resolve, reset }
}
