import { act, renderHook } from '@testing-library/react'
import { resources, type Resource } from '@/admin/resources'
import { useEditorWriteLock } from '@/app/admin/ui/ResourceEditor/useEditorWriteLock'
import {
  changesOnlyMetrics,
  creationRequest,
  sectionContext,
} from '@/app/admin/ui/ResourceEditor/sectionWrite'

function resource(kind: Resource['kind']) {
  const match = resources.find((item) => item.kind === kind)
  if (!match) {
    throw new Error('Missing resource ' + kind)
  }

  return match
}

test('an event sees the write lock immediately and the next render reflects it', () => {
  const { result } = renderHook(useEditorWriteLock)
  const { isLocked, setLocked } = result.current
  expect(isLocked()).toBe(false)
  act(() => {
    setLocked(true)
    expect(isLocked()).toBe(true)
  })
  expect(result.current.locked).toBe(true)
  expect(result.current.isLocked).toBe(isLocked)
  act(() => {
    setLocked(false)
    expect(isLocked()).toBe(false)
  })
  expect(result.current.locked).toBe(false)
})

test('each section sends only the baseline fields its server can compare', () => {
  const baseline = { status: 'planned', page_key: 'about', locale: 'sv', title: 'Private' }
  expect(sectionContext(resource('hike'), baseline, false)).toEqual({
    published: false,
    status: 'planned',
  })
  expect(sectionContext(resource('location'), baseline, true)).toEqual({ published: true })
  expect(sectionContext(resource('page'), baseline, false)).toEqual({
    published: false,
    page_key: 'about',
    locale: 'sv',
  })
  expect(sectionContext(resource('achievement'), baseline, true)).toEqual({})
})

test('page creation omits null entries and preserves intentional empty values in a private draft', () => {
  const submitted = { published: true, content: { title: '', body: 'Text', url: null } }
  const created = creationRequest(resource('page'), submitted, [{ locale: 'sv' }])
  expect(created).toEqual({
    path: 'page-locales/drafts',
    body: { published: false, content: { title: '', body: 'Text' } },
  })
  expect(submitted.published).toBe(true)
  expect(submitted.content.url).toBeNull()
})

test('ordinary creation includes managed translations only when present', () => {
  const location = resource('location')
  const submitted = { name: 'Peak' }
  const translations = [{ locale: 'sv' }]
  expect(creationRequest(location, submitted, [])).toEqual({ path: 'locations', body: submitted })
  expect(creationRequest(location, submitted, translations)).toEqual({
    path: 'locations',
    body: { ...submitted, translation_changes: translations },
  })
})

test('only metric changes can skip refreshing the dependent hike panels', () => {
  const metrics = {
    changes: [{ path: ['distance_km'], before: 10, value: 12 }],
    automationGroups: ['ascent'],
    hasDatasets: false,
    hasTranslations: false,
  }
  expect(changesOnlyMetrics(metrics)).toBe(true)
  for (const edit of [
    { hasDatasets: true },
    { hasTranslations: true },
    { automationGroups: ['route'] },
    { changes: [{ path: ['status'], before: 'planned', value: 'ongoing' }] },
  ]) {
    expect(changesOnlyMetrics({ ...metrics, ...edit })).toBe(false)
  }
})
