import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HikeAutomation } from '@/app/admin/ui/HikeAutomationIndicator'
import { HikeDates } from '@/app/admin/ui/HikeDates'
import {
  canPopulateHikeField,
  canPopulateHikeSection,
  overnightStayEntryFields,
} from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'
import { schemaFor } from '@/admin/resources'

test('actual date wands remain available when manual date entry is read-only', async () => {
  const schema = schemaFor('HikeWrite')
  const onAction = jest.fn()
  const timestamp = '2026-06-01T10:00:00Z'
  const groups = {
    actual_start: {
      enabled: true,
      source: 'recorded',
      fields: ['actual_start_at'],
      alternatives: { recorded: [timestamp] },
      potential_sources: ['recorded', 'live'],
    },
    actual_end: {
      enabled: true,
      source: null,
      fields: ['actual_end_at'],
      alternatives: {},
      potential_sources: ['recorded', 'live'],
    },
  }
  function dates(status: string) {
    const value = { status, time_zone: 'Europe/Stockholm' }
    return (
      <HikeAutomation.Provider value={{ groups, onAction }}>
        <HikeDates
          showAutomation
          schema={schema}
          root={{ schema: 'HikeWrite', value }}
          value={value}
          onChange={jest.fn()}
        />
      </HikeAutomation.Provider>
    )
  }
  const { rerender, container } = render(dates('planned'))
  const start = () => screen.getByRole('button', { name: /Actual start.*Field automation/ })
  expect(start()).toHaveAttribute('data-automation-backed', 'true')
  expect(screen.queryByLabelText('Actual start', { selector: 'input' })).not.toBeInTheDocument()
  fireEvent.click(start())
  expect(screen.getByText(messages.hikeImport.dateReadOnly)).toBeVisible()
  expect(screen.getByRole('button', { name: /Recorded GPX.*2026/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: messages.wand.disable }))
  expect(onAction).toHaveBeenLastCalledWith('actual_start', { enabled: false })
  rerender(dates('ongoing'))
  expect(container.querySelector('[data-field="actual_start_at"] input')).toBeInTheDocument()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: /Actual end.*Field automation/ })).toBeEnabled()
  })
})

test('section badges require at least one entry field and no applicable manual fields', () => {
  expect(canPopulateHikeSection('overnight-stays', [])).toBe(false)
  expect(canPopulateHikeSection('overnight-stays', overnightStayEntryFields)).toBe(true)
  expect(canPopulateHikeSection('route', ['location_id', 'track_collection_id'])).toBe(false)
  expect(canPopulateHikeSection('geography', ['start_point', 'stop_latitude'])).toBe(true)
})

test('stage completion qualifies while hike title and location stay unmarked', () => {
  expect(canPopulateHikeField('journey', 'english.title')).toBe(false)
  expect(canPopulateHikeField('route', 'location_id')).toBe(false)
  expect(canPopulateHikeSection('stage-completion', ['status'])).toBe(true)
  expect(canPopulateHikeSection('stage-completion', ['status', 'completion_at'])).toBe(true)
  expect(canPopulateHikeSection('stage-completion', ['status', 'completion_date'])).toBe(true)
})
