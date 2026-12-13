import {
  adminBreadcrumbLabel,
  adminBreadcrumbRoute,
  adminRoute,
  tagGroupBreadcrumb,
} from '@/admin/routes'

function route(path: string) {
  const parsed = adminRoute(path.split('/').filter(Boolean))
  if (!parsed) {
    throw new Error('Invalid admin fixture route ' + path)
  }

  return parsed
}

test.each([
  '',
  'hikes',
  'track-collections',
  'locations',
  'tags',
  'page-locales',
  'translations',
  'translation-configurations',
  'garmin-inreach',
  'settings',
  'search',
  'field',
  'dev-tools',
])('%s has no breadcrumb on the root workspace', (path) => {
  expect(adminBreadcrumbRoute(route(path))).toBeUndefined()
})

test.each([
  ['track-collections/example', 'track-collections', 'Route templates', 'Forest route'],
  ['hikes/example', 'hikes', 'Hikes', 'Muddus'],
  ['locations/example', 'locations', 'Locations', 'Skuleskogen'],
  ['page-locales/example', 'page-locales', 'Pages', 'About Knut'],
  [
    'translation-configurations/example',
    'translation-configurations',
    'Translation configurations',
    'General content',
  ],
])('%s uses the canonical directory and saved name', (path, parent, label, name) => {
  const trail = adminBreadcrumbRoute(route(path))
  expect(trail?.ancestors).toEqual([{ href: '/admin/' + parent, label }])
  expect(trail && adminBreadcrumbLabel(trail, name)).toBe(name)
  expect(trail && adminBreadcrumbLabel(trail, '  ')).not.toContain('example')
})

test.each([
  ['tags/reorder', 'Reorder tags'],
  ['hikes/new', 'Create hike'],
  ['track-collections/new', 'Create route template'],
  ['translation-configurations/new', 'Add configuration'],
  ['translation-configurations/assignments', 'Field assignments'],
])('%s has an explicit breadcrumb label without a saved name', (path, label) => {
  const trail = adminBreadcrumbRoute(route(path))
  expect(trail && adminBreadcrumbLabel(trail)).toBe(label)
})

test('tag grouping and ordering share the Tags directory breadcrumb', () => {
  for (const path of ['tags/reorder', 'tags/groups/example', 'tags/groups/new', 'tags/new']) {
    expect(adminBreadcrumbRoute(route(path))?.ancestors).toEqual([
      { href: '/admin/tags', label: 'Tags' },
    ])
  }
})

test('saved tags and groups identify their kind and use a canonical parent link', () => {
  const tag = adminBreadcrumbRoute(route('tags/example'))
  const group = adminBreadcrumbRoute(route('tags/groups/waymarking'))
  expect(tag && adminBreadcrumbLabel(tag, 'Partly waymarked')).toBe('Tag: Partly waymarked')
  expect(group && adminBreadcrumbLabel(group, 'Waymarking')).toBe('Group: Waymarking')
  expect(tagGroupBreadcrumb({ id: 'waymarking', name: 'Waymarking' })).toEqual({
    href: '/admin/tags/groups/waymarking',
    label: 'Group: Waymarking',
  })
})
