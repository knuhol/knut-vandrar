import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls/PersistenceControls'
import messages from '@/admin/messages/en.json'

import { confirmAdmin } from '@/admin/confirm'
import { api } from '@/admin/client'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { StageCompletionsEditor } from '@/app/admin/ui/StageCompletionsEditor/StageCompletionsEditor'

jest.mock('@/admin/client')
jest.mock('@/admin/confirm')

const automatic = {
  stage_status: { fields: ['status'], enabled: true },
  stage_completion: { fields: ['completion_date', 'completion_at'], enabled: true },
}

test('upgrades a date-only completion to a full timestamp', async () => {
  const request = jest.mocked(api)
  const stage = {
    track_id: 'track-id',
    number: '1',
    start: 'Storulvån',
    end: 'Sylarna',
    status: 'completed',
    completion_date: '2025-06-26',
    automation: { stage_completion: { ...automatic.stage_completion, enabled: false } },
    override: {
      status: 'completed',
      completion_documented: true,
      completion_date: '2025-06-26',
      completion_at: null,
    },
  }
  const timestamp = '2025-06-26T12:07:48.000Z'
  request
    .mockResolvedValueOnce([stage, { ...stage, track_id: 'other', number: '2' }])
    .mockResolvedValueOnce({
      ...stage,
      completion_at: timestamp,
      override: { ...stage.override, completion_date: null, completion_at: timestamp },
    })

  render(
    <EditorSections>
      <StageCompletionsEditor
        hikeZone="Europe/Stockholm"
        path="hikes/hike-id/stages"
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
  expect(screen.queryByRole('combobox', { name: messages.stageCompletions.override })).toBeNull()
  expect(screen.getByText('Completed', { selector: 'dd' })).toBeVisible()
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

test('draft autosave can complete a stage without documenting a date', async () => {
  const request = jest.mocked(api)
  const stage = {
    track_id: 'track',
    number: '1',
    status: 'pending',
    automatic_status: 'pending',
    automation: automatic,
    override: {
      status: null,
      completion_documented: false,
      completion_date: null,
      completion_at: null,
    },
  }
  request
    .mockReset()
    .mockResolvedValueOnce([stage, { ...stage, track_id: 'other', number: '2' }])
    .mockResolvedValueOnce({
      ...stage,
      status: 'completed',
      override: { ...stage.override, status: 'completed' },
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
  jest.useFakeTimers()
  try {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.stageCompletions.override }))
    fireEvent.click(
      screen.getByRole('option', { name: messages.stageCompletions.statuses.completed }),
    )
    await act(() => jest.advanceTimersByTimeAsync(800))
    expect(request).toHaveBeenLastCalledWith('hikes/h/stages/track?draft_owner=h', 'PATCH', {
      changes: [{ path: ['status'], before: null, value: 'completed' }],
    })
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
    automatic_source: null,
    automation: automatic,
    override: {
      status: null,
      completion_documented: false,
      completion_date: null,
      completion_at: null,
    },
  }
  const request = jest.mocked(api).mockReset()
  const protectedStage = {
    ...stage,
    automation: {
      ...automatic,
      stage_status: { ...automatic.stage_status, enabled: false, source: 'manual' },
    },
    override: { ...stage.override, status: 'completed' },
  }
  request
    .mockResolvedValueOnce([stage, { ...stage, track_id: 'other', number: '2' }])
    .mockResolvedValueOnce(protectedStage)
    .mockResolvedValueOnce(protectedStage)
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
  fireEvent.click(screen.getByRole('button', { name: /Completion status.*Field automation/ }))
  fireEvent.click(screen.getByRole('switch', { name: messages.wand.switch }))
  await screen.findByRole('button', { name: messages.persistence.revertWands })
  expect(request).toHaveBeenLastCalledWith('hikes/hike-id/stages/track-id/preview', 'POST', {
    changes: [{ path: ['status'], before: null, value: 'completed' }],
  })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStage }))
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
          automation: automatic,
          override: {},
        },
        { track_id: 'other', number: '2', automation: automatic, override: {} },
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

test('one selected stage keeps management inapplicable without writing the result', async () => {
  const request = jest
    .mocked(api)
    .mockReset()
    .mockResolvedValueOnce([
      {
        track_id: 'single',
        status: 'completed',
        completion_date: '2022-07-14',
        override: { status: 'completed', completion_documented: true },
        automation: automatic,
      },
    ])
  const { container } = render(
    <EditorSections numbered>
      <StageCompletionsEditor path="hikes/hike-id/stages" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  expect(await screen.findByText(messages.editor.singleStageCompletion)).toBeVisible()
  expect(screen.getByText(messages.editor.readiness.inapplicable)).toBeVisible()
  expect(container.querySelector('#stage-completion')).toHaveAttribute('data-unavailable', 'true')
  expect(screen.queryByRole('button', { name: messages.persistence.saveStage })).toBeNull()
  expect(request).toHaveBeenCalledTimes(1)
})

test.each([true, false])(
  'persists stage bulk action enabled=%s without a manual save',
  async (enabled) => {
    const onDirtyChange = jest.fn()
    const onBulkSaved = jest.fn().mockResolvedValue(undefined)
    jest.mocked(confirmAdmin).mockResolvedValue(true)
    const initial = ['1', '2'].map((number) => ({
      track_id: `stage-${number}`,
      number,
      label: `Stage label ${number}`,
      status: 'completed',
      completion_date: '2025-06-26',
      automation: { stage_completion: { ...automatic.stage_completion, enabled: !enabled } },
      override: {
        status: null,
        completion_documented: enabled,
        completion_date: null,
        completion_at: null,
      },
    }))
    const next = initial.map((stage) => ({
      ...stage,
      automation: { stage_completion: { ...automatic.stage_completion, enabled } },
      override: { ...stage.override, completion_documented: !enabled },
    }))
    const request = jest
      .mocked(api)
      .mockReset()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(next)
    const path = 'hikes/hike-id/stages'
    render(
      <EditorSections>
        <StageCompletionsEditor
          hikeZone="Europe/Stockholm"
          path={path}
          onBulkSaved={onBulkSaved}
          onDirtyChange={onDirtyChange}
        />
      </EditorSections>,
    )
    const section = await waitFor(() => {
      const button = screen.getByRole('button', { name: 'Stage completion' })
      expect(button).toBeEnabled()

      return button
    })
    fireEvent.click(section)
    fireEvent.click(screen.getByRole('button', { name: 'Stage 2' }))
    fireEvent.click(
      screen.getByRole('button', { name: messages.bulkWands[enabled ? 'enable' : 'disable'] }),
    )
    await waitFor(() => {
      expect(onBulkSaved).toHaveBeenCalledTimes(1)
    })
    expect(request.mock.calls).toEqual([
      [path],
      [
        path + '/automation',
        'PUT',
        {
          enabled,
          expected: Object.fromEntries(initial.map((stage) => [stage.track_id, stage.override])),
        },
      ],
    ])
    expect(screen.getByRole('button', { name: 'Stage 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: messages.bulkWands[enabled ? 'enable' : 'disable'] }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: messages.persistence.saveStage })).toBeDisabled()
    expect(screen.queryByRole('button', { name: messages.persistence.revertWands })).toBeNull()
    expect(onDirtyChange.mock.calls).toEqual([[false]])
  },
)

test.each([
  ['2026-10-25T00:30:00.123456Z', '2026-10-25T00:31:00.000Z'],
  ['2026-10-25T01:30:00.123456Z', '2026-10-25T01:31:00.000Z'],
])('preserves the stage completion occurrence across a failed save (%s)', async (before, value) => {
  const stage = {
    track_id: 'one',
    number: '1',
    status: 'completed',
    completion_at: before,
    automation: automatic,
    override: {
      status: 'completed',
      completion_documented: true,
      completion_date: null,
      completion_at: before,
    },
  }
  const request = jest
    .mocked(api)
    .mockReset()
    .mockResolvedValueOnce([stage, { ...stage, track_id: 'two', number: '2' }])
    .mockRejectedValueOnce(new Error('Save unavailable'))
    .mockResolvedValueOnce({
      ...stage,
      completion_at: value,
      override: { ...stage.override, completion_at: value },
    })
  render(
    <EditorSections>
      <StageCompletionsEditor
        path="hikes/h/stages"
        hikeZone="Europe/Stockholm"
        onDirtyChange={jest.fn()}
      />
    </EditorSections>,
  )
  const section = await waitFor(() => {
    const heading = screen.getByRole('button', { name: 'Stage completion' })
    expect(heading).toBeEnabled()

    return heading
  })
  fireEvent.click(section)
  const input = screen.getByLabelText(/Completion date and time/, { selector: 'input' })
  fireEvent.change(input, { target: { value: '2026-10-25T02:31' } })
  const save = screen.getByRole('button', { name: messages.persistence.saveStage })
  fireEvent.click(save)
  await screen.findByText('Save unavailable')
  expect(input).toHaveValue('2026-10-25T02:31')
  fireEvent.click(save)
  await screen.findByText('Saved')
  const change = { changes: [{ path: ['completion_at'], before, value }] }
  expect(request.mock.calls.slice(-2)).toEqual([
    ['hikes/h/stages/one', 'PATCH', change],
    ['hikes/h/stages/one', 'PATCH', change],
  ])
})

test('clears an attempted-save warning when the repeated hour is resolved', async () => {
  const stage = {
    track_id: 'one',
    number: '1',
    status: 'completed',
    completion_date: '2026-10-25',
    automation: { stage_completion: { ...automatic.stage_completion, enabled: false } },
    override: {
      status: 'completed',
      completion_documented: true,
      completion_date: '2026-10-25',
      completion_at: null,
    },
  }
  const request = jest
    .mocked(api)
    .mockReset()
    .mockResolvedValueOnce([stage, { ...stage, track_id: 'two', number: '2' }])
  render(
    <EditorSections>
      <StageCompletionsEditor
        path="hikes/h/stages"
        hikeZone="Europe/Stockholm"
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
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include time' }))
  const input = screen.getByLabelText(/Completion date and time/, { selector: 'input' })
  fireEvent.change(input, { target: { value: '2026-10-25T02:23' } })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStage }))
  expect(input).toBeInvalid()
  expect(screen.getByText(messages.persistence.invalid)).toBeVisible()
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('radio', { name: 'UTC+01:00' }))
  expect(input).toBeValid()
  expect(screen.queryByText(messages.persistence.invalid)).toBeNull()
  fireEvent.change(input, { target: { value: '2026-10-25T03:12' } })
  expect(input).toHaveAttribute('aria-invalid', 'false')
  expect(screen.queryByText(messages.chooseTimeOffset)).toBeNull()

  fireEvent.change(input, { target: { value: '2026-10-25T02:23' } })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStage }))
  expect(screen.getByText(messages.persistence.invalid)).toBeVisible()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include time' }))
  expect(screen.queryByText(messages.persistence.invalid)).toBeNull()
  expect(screen.getByLabelText(/^Completion date/, { selector: 'input' })).toHaveValue('2026-10-25')
  expect(request).toHaveBeenCalledTimes(1)
})
