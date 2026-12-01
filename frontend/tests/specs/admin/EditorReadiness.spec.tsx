import { fireEvent, render, screen } from '@testing-library/react'
import { Fields } from '@/app/admin/ui/Fields'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { SectionSave } from '@/app/admin/ui/SectionSave'
import { editorFieldSections } from '@/admin/editorStructure'
import { schemaFor } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

test('the Missing route badge identifies its absent reference without blocking draft storage', () => {
  const schema = schemaFor('HikeWrite')
  const value = { status: 'planned', time_zone: 'Europe/Stockholm', track_collection_id: null }
  const sections = editorFieldSections(schema, value).filter((section) => section.id === 'route')
  expect(sections[0]).toMatchObject({ progress: 'missing', missingFields: ['track_collection_id'] })
  const { container } = render(
    <EditorSections structure={sections} initialSection="route">
      <Fields
        label="Hike"
        schema={schema}
        sections={sections}
        context={{ schema: 'HikeWrite', value, draftStorage: true }}
        references={{ track_collection_id: { resource: 'track-collections' } }}
        value={value}
        onChange={() => undefined}
      />
    </EditorSections>,
  )
  const input = container.querySelector<HTMLInputElement>(
    '[data-field="track_collection_id"] input',
  )
  expect(input).toHaveAttribute('aria-invalid', 'false')
  expect(input).toHaveAccessibleDescription(messages.persistence.missing)
  expect(input?.validity.valid).toBe(true)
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
