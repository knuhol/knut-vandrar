import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'

import { Fields } from '@/app/admin/ui/Fields/Fields'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { editorPanelLayout } from '@/app/admin/ui/EntityEditorPanels'
import { schemaFor, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

const saved: Json = {
  page_key: 'czech-translation-notes',
  locale: 'cs',
  published: true,
  indexable: true,
  content: {
    type: 'standard',
    eyebrow: 'Jazyk',
    title: 'Poznámky',
    introduction: 'Úvod',
    body_markdown: 'Text',
  },
}

function PageEditor() {
  const [value, setValue] = useState(saved)
  return (
    <EditorSections>
      <Fields
        schema={schemaFor('PageWrite')}
        value={value}
        baseline={saved}
        sectionLayout={(sectionId) =>
          editorPanelLayout({
            resource: 'page-locales',
            sectionId,
            entity: 'page',
            value,
            baseline: saved,
          })
        }
        captions={messages.entityEditor.pageCaptions}
        onChange={setValue}
        label={messages.pages}
      />
    </EditorSections>
  )
}

test('localized page sections start closed, track edits, and clear changes after reverting', () => {
  render(<PageEditor />)
  expect(screen.queryByText('English content')).not.toBeInTheDocument()
  const content = screen.getByRole('button', { name: 'Content' })
  expect(content).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(content)
  const introduction = screen.getByRole('region', { name: messages.entityEditor.introduction })
  const body = screen.getByRole('region', { name: messages.entityEditor.pageBody })
  expect(within(body).getByRole('textbox', { name: 'Body Markdown' })).toHaveValue('Text')
  const title = within(introduction).getByRole('textbox', { name: 'Title' })
  expect(title).toHaveValue('Poznámky')
  fireEvent.change(title, { target: { value: 'Nový název' } })
  expect(screen.getByRole('button', { name: /Content Unsaved changes/ })).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: messages.editorSections.publication }),
  ).toBeInTheDocument()
  fireEvent.change(title, { target: { value: 'Poznámky' } })
  expect(screen.queryByText(messages.unsavedChanges)).not.toBeInTheDocument()
})
