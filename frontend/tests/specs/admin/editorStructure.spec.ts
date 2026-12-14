import {
  editorFieldSections,
  editorStructure,
  missingSectionInputs,
  sectionReadinessBadges,
} from '@/admin/editorStructure'
import { editorSchema, resources, schemaFor } from '@/admin/resources'

test('hike lifecycle changes availability in place and legacy overnight totals are absent', () => {
  const schema = editorSchema(resources[0])
  const planned = editorFieldSections(schema, { status: 'planned' })
  const aborted = editorFieldSections(schema, { status: 'aborted' })
  expect(planned.map((section) => section.id)).toEqual(aborted.map((section) => section.id))
  expect(planned.find((section) => section.id === 'stoppingPoint')).toMatchObject({
    disabled: true,
    progress: 'inapplicable',
  })
  expect(aborted.find((section) => section.id === 'stoppingPoint')?.fields).toContain(
    'stop_latitude',
  )
  expect(planned.find((section) => section.id === 'overnights')).toBeUndefined()
})

test('location readiness follows required values and preserves ungrouped fields', () => {
  const schema = schemaFor('LocationWrite')
  const extended = {
    ...schema,
    properties: { ...schema.properties, survey_note: { type: 'string' } },
  }
  const sections = editorFieldSections(extended, {
    english: { name: '  ' },
    kind: 'trail',
    country_codes: [],
  })
  expect(sections.find((section) => section.id === 'englishContent')).toMatchObject({
    title: 'General',
    progress: 'missing',
    fields: ['english', 'tag_ids'],
  })
  expect(sections.find((section) => section.id === 'details')?.fields).toContain('survey_note')
  const ready = editorFieldSections(schema, {
    english: { name: 'Test trail' },
    country_codes: ['SE'],
  })
  expect(ready.find((section) => section.id === 'englishContent')?.progress).toBe('ready')
})

test('optional location sections report meaningful data and ignore unset defaults', () => {
  const schema = schemaFor('LocationWrite')
  const state = (value: Parameters<typeof editorFieldSections>[1]) =>
    Object.fromEntries(editorFieldSections(schema, value).map(({ id, progress }) => [id, progress]))
  expect(
    state({
      official_url: '  ',
      hiking_months: null,
      water_sources_status: 'unknown',
      ratings: { maintenance: null },
    }),
  ).toMatchObject({ trail: 'optional', season: 'optional', water: 'optional', ratings: 'optional' })
  expect(
    state({
      official_url: 'https://example.com/trail',
      hiking_months: [6, 7, 8, 9],
      water_sources_status: 'known',
      ratings: { maintenance: 0 },
    }),
  ).toMatchObject({ trail: 'ready', season: 'ready', water: 'ready', ratings: 'ready' })
  expect(editorFieldSections(schema, {}).find((section) => section.id === 'trail')).toMatchObject({
    title: 'Location information',
  })
  expect(state({ hiking_months: [] }).season).toBe('optional')
  expect(state({ information_checked_at: '2026-12-09' }).season).toBe('ready')
})

test('missing requirements take precedence over optional translation warnings', () => {
  const schema = schemaFor('LocationWrite')
  const field = (name: string, requiredTranslation = false) => {
    const section = editorFieldSections(
      schema,
      { english: { name, season_note: 'June to September' } },
      {
        'location.name': requiredTranslation ? 'required' : undefined,
        'location.season_note': 'optional',
      },
    ).find((section) => section.id === 'englishContent')
    if (!section) {
      throw new Error('Missing General section')
    }

    return section
  }
  expect(sectionReadinessBadges(field('Trail'))).toEqual(['ready', 'missingTranslations'])
  expect(sectionReadinessBadges(field('Trail', true))).toEqual(['missing'])
  expect(sectionReadinessBadges(field(''))).toEqual(['missing'])
  expect(
    sectionReadinessBadges({ progress: 'inapplicable', optionalTranslationsMissing: true }),
  ).toEqual(['inapplicable'])
})

test.each(['locations', 'page-locales'])(
  '%s keeps contextual fields in their existing editor sections',
  (name) => {
    const resource = resources.find((item) => item.name === name)
    if (!resource) {
      throw new Error('Missing acceptance resource')
    }
    const fields = editorFieldSections(editorSchema(resource), {})
    const structure = editorStructure(resource, fields)
    expect(structure.slice(0, fields.length).map((section) => section.id)).toEqual(
      fields.map((field) => field.id),
    )
    expect(structure.some((section) => ['danger', 'publish'].includes(section.id))).toBe(false)
    expect(structure.some((section) => section.id === 'translations')).toBe(false)
  },
)
test('storage requirements are scoped to active controls and permit incomplete publication data', () => {
  const location = schemaFor('LocationWrite')
  const value = {
    country_codes: [],
    hiking_months: null,
    water_sources_status: 'unknown',
    water_sources: [null],
  }
  expect(missingSectionInputs(location, value, ['water_sources'], true)).toEqual([])
  expect(missingSectionInputs(location, value, ['country_codes', 'hiking_months'], true)).toEqual([
    'country_codes',
  ])
  expect(
    missingSectionInputs(location, { ...value, hiking_months: [] }, ['hiking_months'], true),
  ).toEqual(['hiking_months'])
  expect(
    missingSectionInputs(
      location,
      {
        ...value,
        kind: 'area',
        discovery_bounds: { south: 0 },
      },
      ['discovery_bounds'],
      true,
    ),
  ).toEqual(['discovery_bounds.north', 'discovery_bounds.west', 'discovery_bounds.east'])

  const hike = schemaFor('HikeWrite')
  const draft = {
    english: { title: '' },
    start_latitude: 0,
    cards: [{ type: 'youtube_video', url: null }],
  }
  expect(missingSectionInputs(hike, draft, ['english.title'], true)).toEqual([])
  expect(
    missingSectionInputs(hike, draft, ['start_latitude', 'start_longitude', 'cards'], true),
  ).toEqual(['cards.0.url', 'start_longitude'])
  expect(
    missingSectionInputs(
      schemaFor('PageWrite'),
      {
        page_key: 'about',
        locale: 'en',
        content: { type: 'about', title: '' },
      },
      ['content'],
      true,
    ),
  ).toEqual([])
})
