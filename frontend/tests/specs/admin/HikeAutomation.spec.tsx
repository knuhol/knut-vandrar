import { render, screen } from '@testing-library/react'
import { HikeDates } from '@/app/admin/ui/HikeDates'
import {
  canPopulateHikeField,
  canPopulateHikeSection,
  overnightStayEntryFields,
} from '@/admin/hikeAutomation'
import messages from '@/admin/messages/en.json'
import { schemaFor } from '@/admin/resources'

test('the timeline marks individual actual dates only while their inputs apply', () => {
  const schema = schemaFor('HikeWrite')
  function dates(status: string) {
    const value = { status, time_zone: 'Europe/Stockholm' }
    return (
      <HikeDates
        showAutomation
        schema={schema}
        root={{ schema: 'HikeWrite', value }}
        value={value}
        onChange={jest.fn()}
      />
    )
  }
  const { rerender } = render(dates('planned'))
  const marker = { name: new RegExp(messages.hikeEditor.automaticPopulation) }
  expect(screen.queryAllByRole('img', marker)).toHaveLength(0)
  rerender(dates('ongoing'))
  const start = screen.getByRole('img', marker)
  expect(start).toHaveAttribute('data-hike-automation', 'actual_start_at')
  expect(start).toHaveAttribute('tabindex', '0')
  expect(
    start
      .closest('[data-comparison-cell]')
      ?.querySelector('[data-comparison-value] [data-field="actual_start_at"] input'),
  ).toBeInTheDocument()
  rerender(dates('completed'))
  expect(screen.getAllByRole('img', marker).map((icon) => icon.dataset.hikeAutomation)).toEqual([
    'actual_start_at',
    'actual_end_at',
  ])
})

test('section badges require at least one entry field and no applicable manual fields', () => {
  expect(canPopulateHikeSection('overnight-stays', [])).toBe(false)
  expect(canPopulateHikeSection('overnight-stays', overnightStayEntryFields)).toBe(true)
  expect(canPopulateHikeSection('route', ['location_id', 'track_collection_id'])).toBe(false)
  expect(canPopulateHikeSection('geography', ['start_point', 'stop_latitude'])).toBe(false)
})

test('stage completion qualifies while hike title and location stay unmarked', () => {
  expect(canPopulateHikeField('journey', 'english.title')).toBe(false)
  expect(canPopulateHikeField('route', 'location_id')).toBe(false)
  expect(canPopulateHikeSection('stage-completion', ['status'])).toBe(true)
  expect(canPopulateHikeSection('stage-completion', ['status', 'completion_at'])).toBe(true)
  expect(canPopulateHikeSection('stage-completion', ['status', 'completion_date'])).toBe(true)
})
