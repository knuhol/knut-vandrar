import { editorFieldSections, editorStructure, groupEditorSections } from '@/admin/editorStructure'
import { editorSchema, resources, schemaFor } from '@/admin/resources'

test('hike lifecycle changes availability in place and managed stays keep the totals bookmark', () => {
  const schema = editorSchema(resources[0], true)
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
  expect(planned.find((section) => section.id === 'overnights')).toMatchObject({ disabled: true })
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
  expect(sections.find((section) => section.id === 'englishContent')?.progress).toBe('missing')
  expect(sections.find((section) => section.id === 'details')?.fields).toContain('survey_note')
  const ready = editorFieldSections(schema, {
    english: { name: 'Test trail' },
    country_codes: ['SE'],
  })
  expect(ready.find((section) => section.id === 'englishContent')?.progress).toBe('ready')
})

test.each(['hikes', 'locations'])(
  '%s uses continuous section numbers across its two groups',
  (name) => {
    const resource = resources.find((item) => item.name === name)
    if (!resource) {
      throw new Error('Missing acceptance resource')
    }
    const fields = editorFieldSections(editorSchema(resource, true), {})
    const structure = editorStructure(resource, fields, {
      existing: true,
      published: false,
      hasGeographicLabel: false,
    })
    const groups = groupEditorSections(structure)
    expect(groups.map((group) => group.label)).toEqual(['entityDetails', 'relatedContent'])
    const ordered = groups.flatMap((group) => group.sections)
    expect(ordered.map((section) => section.number)).toEqual(ordered.map((_, index) => index + 1))
    expect(ordered.slice(0, fields.length).map((section) => section.id)).toEqual(
      fields.map((field) => field.id),
    )
    expect(groups[0].sections.at(-1)?.id).toBe('danger')
    expect(groups[1].sections.some((section) => section.id === 'translations')).toBe(true)
  },
)
