import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

import messages from '@/admin/messages/en.json'
import { HikeCards } from '@/app/admin/ui/HikeWorkspace/HikeCards/HikeCards'
import { Fields } from '@/app/admin/ui/Fields/Fields'
import { record, schemaFor, type Json } from '@/admin/resources'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))

function CardsEditor({
  status = 'ongoing',
  workspace = false,
}: {
  status?: string
  workspace?: boolean
}) {
  const [cards, setCards] = useState<Json>([])
  const schema = schemaFor('HikeWrite').properties?.cards
  if (!schema) {
    throw new Error('Missing card schema')
  }

  return (
    <>
      {workspace ? (
        <HikeCards
          schema={schema}
          context={{ schema: 'HikeWrite', value: { status } }}
          value={cards}
          issues={{}}
          onChange={setCards}
        />
      ) : (
        <Fields
          schema={schema}
          context={{ schema: 'HikeWrite', value: { status } }}
          value={cards}
          label="cards"
          onChange={setCards}
        />
      )}
      <output data-testid="cards">{JSON.stringify(cards)}</output>
    </>
  )
}

function types() {
  return (JSON.parse(screen.getByTestId('cards').textContent || '[]') as Json[]).map(
    (card) => record(card).type,
  )
}

test('adds only unused card types, prevents duplicate type changes, and restores removed types', () => {
  render(<CardsEditor />)
  const add = screen.getByRole('button', { name: /Add.*cards/i })
  fireEvent.click(add)
  fireEvent.click(add)
  expect(types()).toEqual(['route', 'gpx_collection'])
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Cards 2 type' }))
  expect(screen.queryByRole('option', { name: 'Route' })).not.toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'GPX route files' })).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })

  for (let index = 0; index < 4; index++) {
    fireEvent.click(add)
  }
  expect(types()).toHaveLength(6)
  expect(new Set(types()).size).toBe(6)
  expect(add).toBeDisabled()
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
  expect(add).toBeEnabled()
  fireEvent.click(add)
  expect(types().at(-1)).toBe('route')
  expect(new Set(types()).size).toBe(6)
})

test.each(['planned', 'completed'] as const)(
  'keeps live tracking out of the %s hike editor',
  (status) => {
    render(<CardsEditor status={status} />)
    const add = screen.getByRole('button', { name: /Add.*cards/i })
    for (let index = 0; index < 6; index++) {
      fireEvent.click(add)
    }
    expect(types()).toHaveLength(6)
    expect(types()).not.toContain('live_position')
    expect(add).toBeDisabled()
  },
)

test('the hike workspace selects new cards and preserves other card settings during removal', () => {
  render(<CardsEditor workspace />)
  const add = screen.getByRole('button', { name: 'Add card' })
  fireEvent.click(add)
  fireEvent.click(add)
  expect(types()).toEqual(['route', 'gpx_collection'])
  fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.hikeEditor.cardType }))
  expect(screen.queryByRole('option', { name: 'Route' })).not.toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: 'Route' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete card' }))
  expect(types()).toEqual(['gpx_collection'])
  fireEvent.click(add)
  expect(types()).toEqual(['gpx_collection', 'route'])
})
