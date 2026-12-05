import { editorFieldSections, editorStructure } from '@/admin/editorStructure'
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
