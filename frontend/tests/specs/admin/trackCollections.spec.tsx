import { fireEvent, render, screen } from '@testing-library/react'
import { Fields } from '@/app/admin/ui/Fields'
import { api } from '@/admin/client'
import { fieldGroups, referencesFor, resources, schemaFor, type Json } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

const hike = resources[0]
const schema = {
  type: 'object',
  properties: { track_collection_id: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
}

function editor(location: string, onChange: (value: Json) => void) {
  const value = { location_id: location, track_collection_id: null }
  return (
    <Fields
      schema={schema}
      value={value}
      onChange={onChange}
      label="Hike"
      bare
      references={referencesFor(hike, value)}
    />
  )
}

test('collection choices follow the selected location and reset after a trail change', async () => {
  const request = jest.mocked(api)
  request.mockResolvedValueOnce({
    items: [
      {
        id: 'first',
        name: 'Trail northbound',
        direction: 'forward',
        location_id: 'first-trail',
        hike_id: null,
      },
    ],
    total: 1,
  })
  request.mockResolvedValueOnce({
    items: [
      {
        id: 'second',
        name: 'Second trail collection',
        direction: 'backward',
        location_id: 'second-trail',
        hike_id: null,
      },
    ],
    total: 1,
  })
  const onChange = jest.fn()
  const { rerender } = render(editor('first-trail', onChange))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.trackCollection }))
  fireEvent.click(
    await screen.findByRole('option', { name: /Trail northbound — forward — Trail template/ }),
  )
  expect(onChange).toHaveBeenCalledWith({
    location_id: 'first-trail',
    track_collection_id: 'first',
  })
  let query = new URL(String(request.mock.calls[0][0]), 'https://example.com')
  expect(query.pathname).toBe('/track-collections')
  expect(query.searchParams.get('location_id')).toBe('first-trail')
  expect(query.searchParams.has('hike_id')).toBe(false)
  rerender(editor('second-trail', onChange))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.trackCollection }))
  await screen.findByRole('option', {
    name: /Second trail collection — backward — Trail template/,
  })
  expect(request).toHaveBeenCalledTimes(2)
  query = new URL(String(request.mock.calls[1][0]), 'https://example.com')
  expect(query.searchParams.get('location_id')).toBe('second-trail')
  expect(
    screen.queryByRole('option', { name: /Trail northbound — forward — Trail template/ }),
  ).not.toBeInTheDocument()
})

test('the route template picker waits for a location', () => {
  render(editor('', jest.fn()))
  expect(screen.getByRole('combobox', { name: messages.trackCollection })).toBeDisabled()
})

test('the template selection is scoped to the location and grouped with route fields', () => {
  expect(referencesFor(hike, { location_id: 'trail' }).track_collection_id.filters).toEqual({
    location_id: 'trail',
  })
  expect(referencesFor(hike, { location_id: 'trail' }, 'hike').track_collection_id.filters).toEqual(
    {
      location_id: 'trail',
      hike_id: 'hike',
    },
  )
  expect(referencesFor(hike, { location_id: null }).track_collection_id.disabled).toBe(true)
  const route = fieldGroups(schemaFor('HikeWrite')).find((group) => group.title === 'route')
  expect(route?.fields).toContain('track_collection_id')
  const stopping = fieldGroups(schemaFor('HikeWrite')).find(
    (group) => group.title === 'stoppingPoint',
  )
  expect(stopping?.fields).toEqual(
    expect.arrayContaining(['stop_latitude', 'stop_longitude', 'stop_stage']),
  )
})
