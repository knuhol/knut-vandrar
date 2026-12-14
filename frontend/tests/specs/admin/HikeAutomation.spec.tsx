import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  HikeAutomation,
  HikeAutomationIndicator,
} from '@/app/admin/ui/HikeAutomationIndicator/HikeAutomationIndicator'
import { EditorSection } from '@/app/admin/ui/EditorSection/EditorSection'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { HikeDates } from '@/app/admin/ui/HikeDates/HikeDates'
import { canPopulateHikeField, sectionAutomationEnabled } from '@/admin/hikeAutomation'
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
      alternatives: { recorded: [timestamp], live: [timestamp] },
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
  function dates(status: string, enabled = true) {
    const value = { status, time_zone: 'Europe/Stockholm' }
    return (
      <HikeAutomation.Provider
        value={{
          groups: { ...groups, actual_start: { ...groups.actual_start, enabled } },
          onAction,
        }}
      >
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
  expect(start().querySelector('svg')).toHaveClass('tabler-icon-wand')
  expect(screen.queryByLabelText('Actual start', { selector: 'input' })).not.toBeInTheDocument()
  fireEvent.click(start())
  expect(screen.getByText(messages.hikeImport.dateReadOnly)).toBeVisible()
  expect(screen.getByText(messages.wand.inUse)).toBeVisible()
  expect(screen.getByRole('button', { name: /Live inReach.*2026/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('switch', { name: messages.wand.switch }))
  expect(onAction).toHaveBeenLastCalledWith('actual_start', { enabled: false })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  rerender(dates('ongoing', false))
  expect(start().querySelectorAll('svg')).toHaveLength(1)
  expect(start().querySelector('svg')).toHaveClass('tabler-icon-wand-off')
  expect(container.querySelector('[data-field="actual_start_at"] input')).toBeInTheDocument()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: /Actual end.*Field automation/ })).toBeEnabled()
  })
})

test('section wand reflects every applicable group and hides when a value is protected', () => {
  const groups = {
    start_coordinates: { fields: ['start_latitude', 'start_longitude'], enabled: true },
    stopping_coordinates: { fields: ['stop_latitude', 'stop_longitude'], enabled: false },
  }
  const ordinary = ['start_latitude', 'start_longitude']
  function section(fields: string[]) {
    return (
      <EditorSections>
        {() => (
          <EditorSection
            title="Geography"
            automationEnabled={sectionAutomationEnabled(groups, fields)}
          />
        )}
      </EditorSections>
    )
  }
  const { rerender } = render(section(ordinary))
  const indicator = () => screen.queryByRole('img', { name: messages.wand.sectionEnabled })
  expect(indicator()).toBeVisible()
  expect(indicator()).toHaveClass('tabler-icon-wand')
  rerender(section([...ordinary, 'stop_latitude', 'stop_longitude']))
  expect(indicator()).not.toBeInTheDocument()
  rerender(section([...ordinary, 'location_id']))
  expect(indicator()).not.toBeInTheDocument()
})

test('manual hike title and location never have field wands', () => {
  expect(canPopulateHikeField('journey', 'english.title')).toBe(false)
  expect(canPopulateHikeField('route', 'location_id')).toBe(false)
})

test('an unresolved hike timezone keeps existing instants visible and defers local editing', () => {
  const value = { status: 'completed', time_zone: null, actual_start_at: '2026-06-01T10:00:00Z' }
  const { container } = render(
    <HikeDates
      schema={schemaFor('HikeWrite')}
      root={{ schema: 'HikeWrite', value }}
      value={value}
      onChange={jest.fn()}
    />,
  )
  expect(screen.getByText(messages.hikeImport.resolveTimeZone)).toBeVisible()
  expect(screen.getByText(value.actual_start_at)).toBeVisible()
  expect(container.querySelector('input[type="datetime-local"]')).toBeNull()
})

test('summarizes alternative overnight sources using the available nights', async () => {
  const days = Array.from(
    { length: 28 },
    (_, index) => `2026-06-${String(index + 1).padStart(2, '0')}`,
  )
  const onAction = jest.fn()
  render(
    <HikeAutomation.Provider
      value={{
        groups: {
          overnight_register: {
            enabled: false,
            source: 'manual',
            fields: ['stays'],
            alternatives: { recorded: [days], live: [[days[0]]] },
            potential_sources: ['recorded', 'live', 'mapshare'],
          },
        },
        onAction,
      }}
    >
      <HikeAutomationIndicator section="overnight-stays" field="stays" fieldLabel="Stay register" />
    </HikeAutomation.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: /Stay register.*Field automation/ }))
  expect(screen.getByText('28 nights')).toBeVisible()
  expect(screen.getByText('1 night')).toBeVisible()
  expect(screen.getByText(messages.wand.unavailable)).toBeVisible()
  expect(screen.queryByText(/2026-06-/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Recorded GPX.*Use 28 nights/ }))
  expect(onAction).toHaveBeenCalledWith('overnight_register', { source: 'recorded' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

test.each([
  ['2026-10-25T00:30:00.123456Z', '2026-10-25T00:31:00.000Z'],
  ['2026-10-25T01:30:00.123456Z', '2026-10-25T01:31:00.000Z'],
])('editing an actual hike start keeps its original repeated hour (%s)', (original, edited) => {
  const baseline = { status: 'completed', time_zone: 'Europe/Stockholm', actual_start_at: original }
  const change = jest.fn()
  function dates(timestamp: string) {
    const value = { ...baseline, actual_start_at: timestamp }
    return (
      <HikeDates
        schema={schemaFor('HikeWrite')}
        root={{ schema: 'HikeWrite', value }}
        baseline={baseline}
        value={value}
        onChange={change}
      />
    )
  }
  const { rerender } = render(dates(original))
  const start = screen.getByLabelText(/^Actual start/, { selector: 'input' })
  fireEvent.change(start, { target: { value: '2026-10-25T02:31' } })
  expect(change).toHaveBeenLastCalledWith({ ...baseline, actual_start_at: edited })
  rerender(dates(edited))
  fireEvent.change(start, { target: { value: '2026-10-25T02:30:00.123' } })
  expect(change).toHaveBeenLastCalledWith(baseline)
})
