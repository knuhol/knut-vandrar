import { act, renderHook } from '@testing-library/react'
import { useEditableRecord } from '@/app/admin/ui/useEditableRecord'
import { hikeFieldScopes } from '@/admin/hikeWorkspace'
import { sectionSubmission } from '@/admin/fieldConditions'
import { schemaFor } from '@/admin/resources'
import { changes, reconcile, type EditState } from '@/admin/persistence'

test('acknowledges exactly the submitted fields while retaining later typing, including a revert during a write', () => {
  const base = { english: { title: 'Old', tagline: 'Old tagline' }, order: 0 }
  const sent = changes(base, { ...base, english: { ...base.english, title: 'Submitted ' } })
  const state: EditState = {
    baseline: base,
    value: { english: { title: 'Old', tagline: 'New tagline' }, order: 0 },
    conflicts: [],
  }
  const saved = { english: { title: 'Submitted', tagline: 'Old tagline' }, order: 3 }
  const next = reconcile(state, saved, sent)
  expect(next.value).toEqual({ english: { title: 'Old', tagline: 'New tagline' }, order: 3 })
  expect(next.conflicts).toEqual([])
  expect(next.baseline).toEqual(saved)
})

test('merges disjoint nested edits, retains both sides of an overlap across refreshes and treats ordered arrays atomically', () => {
  const state = {
    baseline: { english: { title: 'Old', tagline: 'A' }, cards: [1, 2] },
    value: { english: { title: 'Mine', tagline: 'A' }, cards: [2, 1] },
    conflicts: [],
  }
  const remote = { english: { title: 'Theirs', tagline: 'B' }, cards: [1, 3] }
  const result = reconcile(state, remote)
  expect(result.value).toEqual({ english: { title: 'Mine', tagline: 'B' }, cards: [2, 1] })
  expect(result.conflicts).toEqual([['english', 'title'], ['cards']])
  expect(reconcile(result, remote)).toEqual(result)
})

test('uses canonical values when a save normalizes an input', () => {
  const base = { name: 'untitled', regions: ['b', 'a'] }
  const submitted = { ...base, name: 'New title ' }
  const saved = { name: 'New title', regions: ['a', 'b'] }
  expect(
    reconcile({ baseline: base, value: submitted, conflicts: [] }, saved, changes(base, submitted)),
  ).toEqual({ baseline: saved, value: saved, conflicts: [] })
})

test('ignores object key order when comparing equivalent server responses', () => {
  expect(
    changes(
      { fields: { title: 'Hike', alt: 'Trail' } },
      { fields: { alt: 'Trail', title: 'Hike' } },
    ),
  ).toEqual([])
})

test('a section save sends its dependent clears and preserves pending edits in other sections', () => {
  const base = {
    kind: 'area',
    discovery_bounds: { south: 60, north: 61, east: 17, west: 16 },
    english: { name: 'First area' },
  }
  const working = { ...base, kind: 'trail', english: { name: 'Still editing' } }
  const result = sectionSubmission(schemaFor('LocationWrite'), ['kind'], base, working)
  expect(result.scoped).toEqual([
    { path: ['kind'], before: 'area', value: 'trail' },
    { path: ['discovery_bounds'], before: base.discovery_bounds, value: null },
  ])
  expect(working.english.name).toBe('Still editing')
})

test('saving the hike identity does not submit article edits from the same English object', () => {
  const base = { english: { title: 'North', tagline: 'Trail', geographic_label: null } }
  const input = { english: { title: 'South', tagline: 'Coast', geographic_label: 'Sweden' } }
  const result = sectionSubmission(schemaFor('HikeWrite'), ['english.title'], base, input)
  expect(result.scoped).toEqual([{ path: ['english', 'title'], before: 'North', value: 'South' }])
  expect(result.snapshot).toEqual({ english: { ...base.english, title: 'South' } })
})

test('General saves identity and lifecycle dates together', () => {
  const schema = schemaFor('HikeWrite')
  const baseline = { status: 'planned', actual_start_at: null, english: { title: 'North' } }
  const value = {
    status: 'ongoing',
    actual_start_at: '2027-07-01T10:00:00Z',
    english: { title: 'South' },
  }
  const scopes = hikeFieldScopes(schema)
  expect(sectionSubmission(schema, scopes.journey, baseline, value).snapshot).toEqual(value)
})

test('the draft and its baseline stay separate until the submitted scope is acknowledged', () => {
  const baseline = { name: 'Saved', description: 'Original' }
  const { result } = renderHook(() => useEditableRecord(() => baseline))
  const working = { name: 'Submitted', description: 'Unsaved in another section' }
  act(() => {
    result.current.edit(working)
  })
  const pending = result.current.begin([
    { path: ['name'], before: baseline.name, value: working.name },
  ])
  expect(pending).toBeDefined()
  expect(result.current.begin([])).toBeUndefined()
  act(() => {
    result.current.accept({ name: 'Stale background refresh', description: baseline.description })
  })
  expect(result.current.baseline).toEqual(baseline)
  expect(result.current.value).toEqual(working)

  pending?.finish()
  expect(result.current.value).toEqual(working)
  expect(result.current.baseline).toEqual(baseline)

  const retry = result.current.begin([
    { path: ['name'], before: baseline.name, value: working.name },
  ])
  act(() => {
    retry?.acknowledge({ name: 'Canonical response', description: baseline.description })
    retry?.finish()
  })
  expect(result.current.baseline).toEqual({ name: 'Canonical response', description: 'Original' })
  expect(result.current.value).toEqual({
    name: 'Canonical response',
    description: 'Unsaved in another section',
  })
})
