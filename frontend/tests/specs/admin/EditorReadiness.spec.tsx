import { fireEvent, render, screen } from '@testing-library/react'
import { Fields } from '@/app/admin/ui/Fields/Fields'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { SectionSave } from '@/app/admin/ui/SectionSave'
import { RouteScope } from '@/app/admin/ui/RouteScope/RouteScope'
import { editorFieldSections } from '@/admin/editorStructure'
import { schemaFor } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

test('a hike without a route template can remain route-less', () => {
  const schema = schemaFor('HikeWrite')
  const value = { status: 'planned', time_zone: 'Europe/Stockholm', track_collection_id: null }
  const route = editorFieldSections(schema, value).find((section) => section.id === 'route')
  expect(route).toMatchObject({ progress: 'optional', missingFields: [] })
})

test('an unfinished stage range identifies the missing boundary', () => {
  const schema = schemaFor('HikeWrite')
  const value = { status: 'planned', track_collection_id: 'trail', start_stage: 5 }
  const sections = editorFieldSections(schema, value).filter((section) => section.id === 'route')
  expect(sections[0]).toMatchObject({ progress: 'missing', missingFields: ['end_stage'] })
  const { container } = render(
    <EditorSections structure={sections} initialSection="route">
      <Fields
        label="Hike"
        schema={schema}
        sections={sections}
        context={{ schema: 'HikeWrite', value, draftStorage: true }}
        value={value}
        onChange={() => undefined}
      />
    </EditorSections>,
  )
  const input = container.querySelector<HTMLInputElement>('[data-field="end_stage"] input')
  expect(input).toHaveAttribute('aria-invalid', 'false')
  expect(input).toHaveAccessibleDescription(messages.persistence.missing)
})

test('the route scope highlights the missing boundary without flagging it as invalid', () => {
  const stages = [
    { id: 'one', label: 'One' },
    { id: 'two', label: 'Two' },
  ]
  const value = { direction: null, start_stage: 'one', end_stage: null }
  const { rerender } = render(
    <RouteScope
      value={value}
      stages={stages}
      missing={{ end_stage: messages.tags.missingEnd }}
      onChange={jest.fn()}
    />,
  )
  const input = screen.getByRole('combobox', { name: messages.routeScope.endStage })
  expect(input.closest('[data-admin-field-missing="true"]')).toBeInTheDocument()
  expect(input).toHaveAccessibleDescription(messages.tags.missingEnd)
  expect(input).not.toHaveAttribute('aria-invalid', 'true')

  rerender(
    <RouteScope
      value={value}
      stages={stages}
      issues={{ end_stage: messages.tags.missingEnd }}
      missing={{ end_stage: messages.tags.missingEnd }}
      onChange={jest.fn()}
    />,
  )
  expect(input.closest('[data-admin-field-missing="true"]')).not.toBeInTheDocument()
  expect(input).toHaveAttribute('aria-invalid', 'true')
})

test('non-null enum selectors omit the empty option even when the schema supplies a default', () => {
  render(
    <Fields
      label="direction"
      schema={{ type: 'string', enum: ['forward', 'backward'], default: 'forward' }}
      value="forward"
      onChange={() => undefined}
    />,
  )
  fireEvent.mouseDown(screen.getByRole('combobox'))
  expect(screen.getAllByRole('option')).toHaveLength(2)
  expect(screen.queryByText(messages.notSpecified)).not.toBeInTheDocument()
})

test('unchanged explicit Save validates the scope and skips a write', () => {
  const report = jest.fn(),
    save = jest.fn()
  const form = (required: boolean) => (
    <SectionSave
      title="Text"
      autosave={false}
      signature=""
      busy={false}
      pending={false}
      isLocked={() => false}
      blocked={false}
      save={save}
      report={report}
    >
      <label data-field="title">
        Title
        <input required={required} />
      </label>
    </SectionSave>
  )
  const { rerender } = render(form(true))
  fireEvent.click(screen.getByRole('button', { name: 'Save text' }))
  expect(report).toHaveBeenLastCalledWith([
    { path: ['title'], message: messages.persistence.required },
  ])
  rerender(form(false))
  fireEvent.click(screen.getByRole('button', { name: 'Save text' }))
  expect(report).toHaveBeenLastCalledWith([])
  expect(save).not.toHaveBeenCalled()
})
