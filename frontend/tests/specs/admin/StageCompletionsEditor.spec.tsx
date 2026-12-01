import { fireEvent, render, screen, waitFor } from '@testing-library/react'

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

  const section = await screen.findByRole('button', { name: 'Stage completion' })
  await waitFor(() => {
    expect(section).toBeEnabled()
  })
  fireEvent.click(section)
  expect(screen.getByLabelText('Completion date')).toHaveValue('2025-06-26')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include time' }))
  const input = screen.getByLabelText(/Completion date and time/)
  fireEvent.change(input, { target: { value: '2025-06-26T14:07:48' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => {
    expect(request).toHaveBeenLastCalledWith('hikes/hike-id/stages/track-id', 'PUT', {
      status: 'completed',
      completion_date: null,
      completion_at: timestamp,
    })
  })
  expect(await screen.findByText('Stage completion saved.')).toBeVisible()
})
