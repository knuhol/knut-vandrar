import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { EditorSection } from '@/app/admin/ui/EditorSection/EditorSection'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { invalidFields, revealIssues } from '@/app/admin/ui/SectionSave'

test('application validation opens and focuses the first invalid section, then advances after correction', async () => {
  const submitted = jest.fn()
  render(
    <form
      aria-label="Editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        const issues = invalidFields(event.currentTarget)
        if (issues.length > 0) {
          revealIssues(issues, event.currentTarget)
        } else {
          submitted()
        }
      }}
    >
      <EditorSections numbered>
        <EditorSection sectionId="route" title="Route">
          <label data-field="start">
            Start
            <input required />
          </label>
        </EditorSection>
        <EditorSection sectionId="content" title="Content">
          <label data-field="title">
            Title
            <input required />
          </label>
        </EditorSection>
      </EditorSections>
    </form>,
  )
  const form = screen.getByRole<HTMLFormElement>('form', { name: 'Editor' })
  const route = screen.getByRole('button', { name: /Route/ })
  const content = screen.getByRole('button', { name: /Content/ })
  expect(form.noValidate).toBe(true)
  expect(route).toHaveAttribute('aria-expanded', 'false')
  expect(content).toHaveAttribute('aria-expanded', 'false')

  fireEvent.submit(form)
  expect(submitted).not.toHaveBeenCalled()
  expect(route).toHaveAttribute('aria-expanded', 'true')
  expect(content).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => {
    expect(screen.getByLabelText('Start')).toHaveFocus()
  })

  fireEvent.change(screen.getByLabelText('Start'), { target: { value: 'Kloten' } })
  fireEvent.submit(form)
  expect(submitted).not.toHaveBeenCalled()
  expect(route).toHaveAttribute('aria-expanded', 'false')
  expect(content).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => {
    expect(screen.getByLabelText('Title')).toHaveFocus()
  })

  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A forest hike' } })
  fireEvent.submit(form)
  expect(screen.getByLabelText('Start')).toHaveValue('Kloten')
  expect(submitted).toHaveBeenCalledTimes(1)
})

test('a section URL opens its accordion and follows subsequent selections', () => {
  HTMLElement.prototype.scrollIntoView = jest.fn()
  window.history.replaceState(null, '', '/admin/hikes/one#route')
  try {
    render(
      <EditorSections linked initialSection="journey">
        <EditorSection sectionId="journey" title="Journey">
          Journey fields
        </EditorSection>
        <EditorSection sectionId="route" title="Route">
          Route fields
        </EditorSection>
      </EditorSections>,
    )
    expect(screen.getByRole('button', { name: 'Route' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Journey' }))
    expect(window.location.hash).toBe('#journey')
    fireEvent.click(screen.getByRole('button', { name: 'Journey' }))
    expect(window.location.hash).toBe('')
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    window.history.replaceState(null, '', '/')
  }
})

test('a requested section falls back only once its unavailability is known', () => {
  const structure = [
    { id: 'journey', title: 'General', progress: 'ready' },
    { id: 'stages', title: 'Stages', progress: 'unknown' },
  ] as const
  function workspace(progress: 'unknown' | 'inapplicable') {
    return (
      <EditorSections
        initialSection="stages"
        unavailableInitialSectionFallback="journey"
        structure={[...structure]}
      >
        <EditorSection sectionId="journey" title="General" />
        <EditorSection sectionId="stages" title="Stages" disabled progress={progress} />
      </EditorSections>
    )
  }
  const { rerender } = render(workspace('unknown'))
  const general = screen.getByRole('button', { name: 'General' })
  expect(general).toHaveAttribute('aria-expanded', 'false')
  rerender(workspace('inapplicable'))
  expect(general).toHaveAttribute('aria-expanded', 'true')
})

test('the index and headers share order, readiness and reasons while preserving mounted edits', () => {
  const structure = [
    { id: 'notes', title: 'Notes', progress: 'optional' },
    {
      id: 'stop',
      title: 'Stopping point',
      progress: 'inapplicable',
      disabled: true,
      summary: 'Used when a hike is aborted.',
    },
  ] as const
  render(
    <EditorSections structure={[...structure]} initialSection="notes">
      <EditorSection sectionId="notes" title="Notes" progress="incomplete">
        <input aria-label="Note" />
      </EditorSection>
      <EditorSection sectionId="stop" title="Stopping point" />
    </EditorSections>,
  )
  const index = screen.getByRole('navigation', { name: 'Sections' })
  expect([...index.querySelectorAll('a')].map((link) => link.hash)).toEqual(['#notes', '#stop'])
  expect(index.querySelector('a')).toHaveAccessibleName('Notes — Incomplete')
  expect(screen.getByRole('button', { name: 'Stopping point' })).toHaveAccessibleDescription(
    'Not applicable Used when a hike is aborted.',
  )
  const input = screen.getByRole('textbox', { name: 'Note' })
  fireEvent.change(input, { target: { value: 'Remember this' } })
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
  expect(input).toHaveValue('Remember this')
})

test.each([false, true])(
  'index navigation preserves edits and repeats feedback with sequential navigation %s',
  async (sequentialNavigation) => {
    const expandedAtScroll: (string | null)[] = []
    const scroll = jest.fn(function (this: HTMLElement) {
      expandedAtScroll.push(
        this.querySelector('.MuiAccordionSummary-root')?.getAttribute('aria-expanded') ?? null,
      )
    })
    HTMLElement.prototype.scrollIntoView = scroll
    const media = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    })
    const animate = jest.fn(() => ({ cancel: jest.fn() }))
    Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true })
    const structure = [
      { id: 'one', title: 'One', progress: 'ready' },
      { id: 'two', title: 'Two', progress: 'optional', related: true },
    ] as const
    try {
      render(
        <EditorSections
          sequentialNavigation={sequentialNavigation}
          initialSection="one"
          structure={[...structure]}
        >
          <EditorSection sectionId="one" title="One">
            <input aria-label="Draft" />
          </EditorSection>
          <EditorSection sectionId="two" title="Two" />
        </EditorSections>,
      )
      const link = screen
        .getByRole('navigation', { name: 'Sections' })
        .querySelector<HTMLAnchorElement>('a[href="#two"]')
      if (!link) {
        throw new Error('Missing index link')
      }
      const draft = screen.getByLabelText('Draft')
      fireEvent.change(draft, { target: { value: 'Pending edit' } })
      fireEvent.click(link)
      await waitFor(() => {
        expect(animate).toHaveBeenCalledTimes(1)
      })
      fireEvent.click(link)
      await waitFor(() => {
        expect(animate).toHaveBeenCalledTimes(2)
      })
      expect(animate.mock.contexts).toEqual([
        document.getElementById('two'),
        document.getElementById('two'),
      ])
      expect(expandedAtScroll).toEqual(sequentialNavigation ? ['false', 'true'] : ['true'])
      expect(screen.getByRole('button', { name: 'One' })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.getByRole('button', { name: 'Two' })).toHaveAttribute('aria-expanded', 'true')
      expect(draft).toHaveValue('Pending edit')
    } finally {
      if (media) {
        Object.defineProperty(window, 'matchMedia', media)
      } else {
        Reflect.deleteProperty(window, 'matchMedia')
      }
      Reflect.deleteProperty(HTMLElement.prototype, 'animate')
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
      window.history.replaceState(null, '', '/')
    }
  },
)

test('a publication error is shown on the affected section header while collapsed', () => {
  render(
    <EditorSections>
      <EditorSection title="Route" progress="ready" validationError />
      <EditorSection title="Article" progress="ready" />
    </EditorSections>,
  )
  expect(screen.getByRole('button', { name: /Route/ })).toHaveAccessibleDescription(
    'Validation error',
  )
  expect(screen.getByRole('button', { name: /Article/ })).not.toHaveAccessibleDescription(
    'Validation error',
  )
})
