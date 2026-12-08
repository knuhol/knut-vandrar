import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls'
import messages from '@/admin/messages/en.json'

import { api } from '@/admin/client'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { StageCompletionsEditor } from '@/app/admin/ui/StageCompletionsEditor'

jest.mock('@/admin/client')

test('upgrades a date-only completion to a full timestamp', async () => {
  const request = jest.mocked(api)
  const stage = {
    track_id: 'track-id',
    number: '1',
    start: 'Storulvån',
    end: 'Sylarna',
    status: 'completed',
    completion_date: '2025-06-26',
    override: { status: 'completed', completion_date: '2025-06-26' },
  }
  const timestamp = '2025-06-26T12:07:48.000Z'
  request.mockResolvedValueOnce([stage]).mockResolvedValueOnce({
    ...stage,
    completion_at: timestamp,
    override: { status: 'completed', completion_date: null, completion_at: timestamp },
  })

  render(
    <EditorSections>
      <StageCompletionsEditor path="hikes/hike-id/stages" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )

  const section = await waitFor(() => {
    const button = screen.getByRole('button', { name: 'Stage completion' })
    expect(button).toBeEnabled()
    return button
  })
  fireEvent.click(section)
  expect(screen.getByLabelText(/^Completion date/, { selector: 'input' })).toHaveValue('2025-06-26')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include time' }))
  const input = screen.getByLabelText(/Completion date and time/, { selector: 'input' })
  fireEvent.change(input, { target: { value: '2025-06-26T14:07:48' } })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStage }))

  await waitFor(() => {
    expect(request).toHaveBeenLastCalledWith('hikes/hike-id/stages/track-id', 'PATCH', {
      changes: [
        { path: ['completion_date'], before: '2025-06-26', value: null },
        { path: ['completion_at'], before: null, value: timestamp },
      ],
    })
  })
  expect(await screen.findByText('Saved')).toBeVisible()
})

test('completion waits for a date before draft autosave', async () => {
  const request = jest.mocked(api)
  const stage = { track_id: 'track', number: '1', status: 'pending', override: {} }
  request
    .mockReset()
    .mockResolvedValueOnce([stage])
    .mockResolvedValueOnce({
      ...stage,
      override: { status: 'completed', completion_date: '2025-06-26' },
    })
  render(
    <DraftOwner.Provider value="h">
      <EditorSections>
        <StageCompletionsEditor path="hikes/h/stages" onDirtyChange={jest.fn()} />
      </EditorSections>
    </DraftOwner.Provider>,
  )
  const section = await waitFor(() => {
    const button = screen.getByRole('button', { name: 'Stage completion' })
    expect(button).toBeEnabled()
    return button
  })
  fireEvent.click(section)
  fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.stageCompletions.override }))
  fireEvent.click(
    screen.getByRole('option', { name: messages.stageCompletions.statuses.completed }),
  )
  expect(screen.getByText(messages.persistence.waitStage)).toBeVisible()
  jest.useFakeTimers()
  try {
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(request).toHaveBeenCalledTimes(1)
    fireEvent.change(screen.getByLabelText(/^Completion date/, { selector: 'input' }), {
      target: { value: '2025-06-26' },
    })
    await act(() => jest.advanceTimersByTimeAsync(800))
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    jest.useRealTimers()
  }
})

test('protecting an undated automatic completion retains its result', async () => {
  const stage = {
    track_id: 'track-id',
    number: '1',
    status: 'completed',
    automatic_status: 'completed',
    automatic_source: 'completed_hike',
    override: { status: null, completion_date: null, completion_at: null },
  }
  const request = jest.mocked(api).mockReset()
  request.mockResolvedValueOnce([stage]).mockResolvedValueOnce({
    ...stage,
    override: { ...stage.override, status: 'completed' },
  })
  render(
    <EditorSections>
      <StageCompletionsEditor path="hikes/hike-id/stages" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  const section = await waitFor(() => {
    const button = screen.getByRole('button', { name: 'Stage completion' })
    expect(button).toBeEnabled()
    return button
  })
  fireEvent.click(section)
  fireEvent.click(screen.getByRole('button', { name: /Field automation/ }))
  fireEvent.click(screen.getByRole('switch', { name: messages.wand.switch }))
  await waitFor(() => {
    expect(request).toHaveBeenLastCalledWith('hikes/hike-id/stages/track-id', 'PATCH', {
      changes: [{ path: ['status'], before: null, value: 'completed' }],
    })
  })
})

test.each([
  ['2026-06-01T22:43:18Z', '2026-06-02', '2 Jun 2026, 00:43:18'],
  [null, '2026-06-02', '2026-06-02'],
  [null, null, messages.stageCompletions.automaticDateUnavailable],
])(
  'shows recorded result %s and %s in the hike time zone',
  async (automatic_at, automatic_date, expected) => {
    jest
      .mocked(api)
      .mockReset()
      .mockResolvedValueOnce([
        {
          track_id: 'recorded',
          number: '1',
          status: 'completed',
          automatic_at,
          automatic_date,
          override: {},
        },
      ])
    render(
      <EditorSections>
        <StageCompletionsEditor
          hikeZone="Europe/Stockholm"
          path="hikes/h/stages"
          onDirtyChange={jest.fn()}
        />
      </EditorSections>,
    )
    const section = await waitFor(() => {
      const button = screen.getByRole('button', { name: 'Stage completion' })
      expect(button).toBeEnabled()
      return button
    })
    fireEvent.click(section)
    expect(await screen.findByText(expected, { selector: 'dd' })).toBeVisible()
  },
)
