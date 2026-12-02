import { fireEvent, render, screen } from '@testing-library/react'

import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { ReferenceField } from '@/app/admin/ui/ReferenceField'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

const firstPage = Array.from({ length: 20 }, (_, index) => ({
  id: String(index),
  name: `Trail ${String(index + 1)}`,
}))
const lastLocation = { id: 'later-trail', name: 'Kungsleden' }

function renderPicker() {
  const onChange = jest.fn()
  render(
    <ReferenceField
      label="Location"
      resource="locations"
      value={null}
      required
      onChange={onChange}
    />,
  )
  return { input: screen.getByRole('combobox', { name: /Location/ }), onChange }
}

beforeEach(() => {
  jest.mocked(api).mockReset()
  jest
    .mocked(api)
    .mockResolvedValueOnce({ items: firstPage, total: 21 })
    .mockResolvedValueOnce({ items: [lastLocation], total: 21 })
})

test('loads another page near the bottom of the dropdown and stops at the last page', async () => {
  const { input, onChange } = renderPicker()
  expect(api).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: messages.loadMoreRecords })).not.toBeInTheDocument()

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  await screen.findByRole('option', { name: 'Trail 20' })
  expect(api).toHaveBeenCalledTimes(1)
  const list = screen.getByRole('listbox')
  Object.defineProperties(list, {
    scrollHeight: { value: 800 },
    clientHeight: { value: 300 },
    scrollTop: { value: 100, writable: true },
  })
  fireEvent.scroll(list)
  expect(api).toHaveBeenCalledTimes(1)

  list.scrollTop = 470
  fireEvent.scroll(list)
  fireEvent.scroll(list)
  const location = await screen.findByRole('option', { name: lastLocation.name })
  expect(api).toHaveBeenLastCalledWith('locations?locale=en&limit=20&offset=20')
  fireEvent.scroll(list)
  expect(api).toHaveBeenCalledTimes(2)
  fireEvent.click(location)
  expect(onChange).toHaveBeenCalledWith(lastLocation.id, lastLocation.name)
})

test('finds a typed location on a later page even without visible results to scroll', async () => {
  const { input } = renderPicker()
  fireEvent.change(input, { target: { value: lastLocation.name } })
  expect(await screen.findByRole('option', { name: lastLocation.name })).toBeVisible()
  expect(api).toHaveBeenCalledTimes(2)
})
