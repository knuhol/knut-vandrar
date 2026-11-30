import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

import { Fields } from '@/app/admin/ui/Fields'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { api } from '@/admin/client'
import { fieldApplies, prepareDraft, prepareWrite } from '@/admin/fieldConditions'
import { initialHikeSection } from '@/admin/hikeWorkflow'
import {
  initialValue,
  record,
  referencesFor,
  resources,
  schemaFor,
  type Json,
} from '@/admin/resources'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

function Editor({
  schemaName,
  initial,
  draft = false,
}: {
  schemaName: string
  initial: Json
  draft?: boolean
}) {
  const schema = schemaFor(schemaName)
  const [value, setValue] = useState(initial)
  return (
    <EditorSections
      numbered={draft}
      initialSection={draft ? initialHikeSection(initial, { published: false }) : undefined}
    >
      <Fields
        schema={schema}
        references={
          schemaName === 'HikeWrite' ? referencesFor(resources[0], value, 'hike-id') : undefined
        }
        value={value}
        baseline={initial}
        label="Editor"
        onChange={(next) => {
          setValue(prepareDraft(schema, next))
        }}
      />
      <output data-testid="draft">{JSON.stringify(value)}</output>
    </EditorSections>
  )
}

function select(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }))
  fireEvent.click(screen.getByRole('option', { name: option }))
}

test('a hike draft opens its first incomplete section and lets editors jump to another', () => {
  const initial = {
    ...record(initialValue(schemaFor('HikeWrite'))),
    status: 'completed',
    planned_start_at: '2026-07-01T08:00:00Z',
  }
  render(<Editor schemaName="HikeWrite" initial={initial} draft />)
  const journey = screen.getByRole('button', { name: /Hike details/ })
  const route = screen.getByRole('button', { name: /Route and coordinates/ })
  expect(journey).toHaveAttribute('aria-expanded', 'true')
  expect(journey).toHaveAccessibleDescription('Incomplete')
  expect(screen.queryByLabelText('planned start at')).not.toBeInTheDocument()
  fireEvent.click(route)
  expect(journey).toHaveAttribute('aria-expanded', 'false')
  expect(journey).toHaveAccessibleDescription('Incomplete Completed')
  expect(route).toHaveAttribute('aria-expanded', 'true')
})

test('saved hike references display their names before opening either picker', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'locations/forest?locale=en'
          ? { id: 'forest', name: 'Forest area' }
          : { id: 'route', name: 'Forest route' },
      ),
    )
  render(
    <Editor
      schemaName="HikeWrite"
      initial={{ status: 'completed', location_id: 'forest', track_collection_id: 'route' }}
    />,
  )
  expect(await screen.findByDisplayValue('Forest area')).toBeInTheDocument()
  expect(await screen.findByDisplayValue(/Forest route/)).toBeInTheDocument()
  expect(api).toHaveBeenCalledWith('locations/forest?locale=en')
  expect(api).toHaveBeenCalledWith('track-collections/route?locale=en')
  jest.mocked(api).mockReset()
})

test('status changes update fields across sections and preserve hidden stopping edits', () => {
  const initial = {
    ...record(initialValue(schemaFor('HikeWrite'))),
    status: 'aborted',
    stop_latitude: 59,
    stop_longitude: 15,
    stop_stage: '11',
  }
  render(<Editor schemaName="HikeWrite" initial={initial} />)
  fireEvent.click(screen.getByRole('button', { name: /Route and coordinates/ }))
  expect(screen.getByRole('spinbutton', { name: 'stop latitude' })).toHaveValue(59)
  expect(screen.getByRole('textbox', { name: 'stop stage' })).toHaveValue('11')
  fireEvent.click(screen.getByRole('button', { name: /Hike details/ }))
  select('status', 'completed')
  fireEvent.click(screen.getByRole('button', { name: /Route and coordinates/ }))
  expect(screen.queryByRole('spinbutton', { name: 'stop latitude' })).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'stop stage' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Hike details/ }))
  select('status', 'aborted')
  fireEvent.click(screen.getByRole('button', { name: /Route and coordinates/ }))
  expect(screen.getByRole('textbox', { name: 'stop stage' })).toHaveValue('11')
})

test('named route fields follow scope and retain edits when toggled', () => {
  render(
    <Editor
      schemaName="HikeWrite"
      initial={{
        ...record(initialValue(schemaFor('HikeWrite'))),
        route_scope: 'named_hiking_route',
        named_route_name: 'Treparksmötet',
      }}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Route and coordinates/ }))
  expect(screen.getByRole('textbox', { name: 'named route name' })).toHaveValue('Treparksmötet')
  select('route scope', 'custom route')
  expect(screen.queryByRole('textbox', { name: 'named route name' })).not.toBeInTheDocument()
  select('route scope', 'named hiking route')
  expect(screen.getByRole('textbox', { name: 'named route name' })).toHaveValue('Treparksmötet')
})

test('unknown practical information hides options and submission clears invalid dependencies without mutating drafts', () => {
  const schema = schemaFor('LocationWrite')
  const value = {
    ...record(initialValue(schema)),
    kind: 'area',
    is_loop: true,
    water_sources_status: 'unknown',
    water_sources: ['natural'],
    overnight_options_status: 'unknown',
    overnight_options: ['tent'],
    overnight_restrictions_status: 'unknown',
    overnight_restrictions: ['fees_apply'],
  }
  render(<Editor schemaName="LocationWrite" initial={value} />)
  fireEvent.click(screen.getByRole('button', { name: /Water sources/ }))
  expect(screen.queryByRole('button', { name: /Add.*water sources/i })).not.toBeInTheDocument()
  select('water sources status', 'known')
  expect(screen.getByRole('combobox', { name: 'water sources 1' })).toHaveTextContent('natural')
  const submitted = record(prepareWrite(schema, value))
  expect(submitted).toMatchObject({
    is_loop: null,
    water_sources: [],
    overnight_options: [],
    overnight_restrictions: [],
  })
  fireEvent.click(screen.getByRole('button', { name: /Overnight stays and restrictions/ }))
  select('overnight options status', 'known')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'overnight options 1' }))
  const shelter = screen.getByRole('option', { name: 'Shelter' })
  const wilderness = screen.getByRole('option', { name: 'Wilderness hut' })
  const rental = screen.getByRole('option', { name: 'Rental wilderness hut' })
  for (const option of [shelter, wilderness, rental]) {
    expect(option.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  }
  fireEvent.click(wilderness)
  expect(screen.getByRole('combobox', { name: 'overnight options 1' })).toHaveTextContent(
    'Wilderness hut',
  )
  expect(value.water_sources).toEqual(['natural'])
  expect(value.is_loop).toBe(true)
})

test.each([
  ['planned', ['planned_start_at', 'planned_end_at']],
  ['ongoing', ['actual_start_at', 'planned_end_at']],
  ['completed', ['actual_start_at', 'actual_end_at']],
  ['aborted', ['actual_start_at', 'actual_end_at', 'stop_latitude', 'stop_longitude']],
])('%s exposes the applicable timestamps and stopping coordinates', (status, expected) => {
  const schema = schemaFor('HikeWrite')
  const value = { status }
  const context = { schema: 'HikeWrite', value }
  const fields = [
    'planned_start_at',
    'planned_end_at',
    'actual_start_at',
    'actual_end_at',
    'stop_latitude',
    'stop_longitude',
  ]
  expect(fields.filter((key) => fieldApplies(schema, key, value, context)).sort()).toEqual(
    [...expected].sort(),
  )
})

test('clearing stopping coordinates or overnight recording time clears dependent submitted values', () => {
  const schema = schemaFor('HikeWrite')
  const value = {
    status: 'aborted',
    stop_latitude: null,
    stop_longitude: null,
    stop_stage: '11',
    overnights_recorded_at: null,
    overnights: [{ accommodation_type: 'tent', night_count: 2 }],
  }
  expect(prepareWrite(schema, value)).toMatchObject({ stop_stage: null, overnights: [] })
  expect(value.stop_stage).toBe('11')
})

test('page templates follow the selected page and hide irrelevant template fields', () => {
  const schema = schemaFor('PageWrite')
  const value = prepareDraft(schema, {
    page_key: 'privacy-policy',
    content: { type: 'about', title: 'Shared title', portrait_alt: 'Portrait' },
  })
  expect(record(value).content).toMatchObject({ type: 'standard', title: 'Shared title' })
  expect(record(record(value).content).portrait_alt).toBeUndefined()
  render(<Editor schemaName="PageWrite" initial={value} />)
  fireEvent.click(screen.getByRole('button', { name: 'Content' }))
  expect(screen.queryByRole('combobox', { name: /type/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: /portrait alt/ })).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: /^title/ })).toHaveValue('Shared title')
})

test('historic hike dates and stopping data survive a status change', () => {
  const value = {
    status: 'completed',
    planned_start_at: '2026-07-01T12:00:00Z',
    planned_end_at: '2026-07-04T12:00:00Z',
    stop_latitude: 59,
    stop_longitude: 15,
    stop_stage: '11',
  }
  expect(prepareWrite(schemaFor('HikeWrite'), value)).toEqual(value)
})
