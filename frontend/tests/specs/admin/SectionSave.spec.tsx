import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PersistenceControls } from '@/app/admin/ui/PersistenceControls/PersistenceControls'
import { SectionSave } from '@/app/admin/ui/SectionSave'

test('debounces the latest draft edit and reports invalid input without navigation or focus changes', async () => {
  jest.useFakeTimers()
  try {
    const save = jest.fn().mockResolvedValue(undefined)
    const report = jest.fn()
    function section(signature: string, invalid: boolean) {
      return (
        <>
          <button>Other section</button>
          <SectionSave
            title="Content"
            autosave
            signature={signature}
            busy={false}
            pending={false}
            isLocked={() => false}
            blocked={false}
            save={save}
            report={report}
          >
            <label data-field="english.title">
              Title
              <input required={invalid} />
            </label>
          </SectionSave>
        </>
      )
    }
    const { rerender } = render(section('a', false))
    const other = screen.getByRole('button', { name: 'Other section' })
    other.focus()
    await act(() => jest.advanceTimersByTimeAsync(500))
    rerender(section('ab', true))
    await act(() => jest.advanceTimersByTimeAsync(799))
    expect(report).not.toHaveBeenCalled()
    await act(() => jest.advanceTimersByTimeAsync(1))
    expect(report).toHaveBeenCalledWith([
      {
        path: ['english', 'title'],
        message: 'Enter a value.',
      },
    ])
    expect(save).not.toHaveBeenCalled()
    expect(other).toHaveFocus()
    rerender(section('abc', false))
    await act(() => jest.advanceTimersByTimeAsync(800))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(false)
    expect(other).toHaveFocus()
  } finally {
    jest.useRealTimers()
  }
})

test('manual Save retains its identity through pending, validation and network failure', () => {
  const props = { signature: 'edited', action: 'Save content', onSave: jest.fn(), automatic: false }
  const { rerender } = render(<PersistenceControls {...props} />)
  const button = screen.getByRole('button', { name: 'Save content' })
  rerender(<PersistenceControls {...props} pending />)
  expect(button).toBeDisabled()
  rerender(<PersistenceControls {...props} invalid />)
  expect(button).toBeEnabled()
  rerender(<PersistenceControls {...props} failure="Connection lost" />)
  expect(screen.getByRole('button', { name: 'Save content' })).toBe(button)
  expect(screen.getByRole('alert')).toHaveTextContent('Connection lost')
  rerender(<PersistenceControls {...props} automatic invalid />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  rerender(<PersistenceControls {...props} automatic failure="Connection lost" />)
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
})

test('the mobile footer shortens the action while keeping mode and status together', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia')
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() }),
  })
  try {
    render(
      <PersistenceControls
        signature=""
        action="Save content"
        automatic={false}
        onSave={jest.fn()}
      />,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    const mode = screen.getByText('Manual save')
    expect(button.nextElementSibling).toBe(mode.parentElement)
    expect(mode.nextElementSibling).toBe(screen.getByText('Saved'))
  } finally {
    if (original) {
      Object.defineProperty(window, 'matchMedia', original)
    } else {
      Reflect.deleteProperty(window, 'matchMedia')
    }
  }
})

test('a supporting control cannot validate or trigger the section save', async () => {
  const save = jest.fn().mockResolvedValue(undefined)
  const report = jest.fn()
  render(
    <SectionSave
      title="Route"
      autosave={false}
      signature="changed"
      busy={false}
      pending={false}
      isLocked={() => false}
      blocked={false}
      save={save}
      report={report}
      supportingControls={
        <label data-field="upload">
          Upload metadata
          <input required />
        </label>
      }
    >
      <input aria-label="Route name" data-field="route" defaultValue="Trail" />
    </SectionSave>,
  )
  const supportingInput = screen.getByRole('textbox', { name: 'Upload metadata' })
  fireEvent.keyDown(supportingInput, { key: 'Enter', ctrlKey: true })
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save route' }))
  await waitFor(() => {
    expect(save).toHaveBeenCalledWith(true)
  })
  expect(report).not.toHaveBeenCalled()
})
