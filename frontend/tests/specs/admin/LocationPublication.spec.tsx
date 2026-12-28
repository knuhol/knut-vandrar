import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { api } from '@/admin/client'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { confirmLocationPublication } from '@/app/admin/ui/Locations/LocationPublication'

jest.mock('@/admin/client', () => ({
  api: jest.fn(),
}))

const hikes = [
  { id: 'one', name: 'Kloten' },
  { id: 'two', name: 'Ånnaboda' },
]

async function review(published: boolean, items = hikes) {
  jest
    .mocked(api)
    .mockResolvedValueOnce({ published, revision: 'observed', name: 'Trail', hikes: items })
  render(<AdminConfirmation />)
  let result: ReturnType<typeof confirmLocationPublication> | undefined
  await act(async () => {
    result = confirmLocationPublication('location', published)
    await Promise.resolve()
  })

  const dialog = within(await screen.findByRole('dialog'))
  async function choose(name: string) {
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name }))
      await result
    })

    return result
  }

  return { dialog, choose }
}

test('withdrawal lists every published hike and Cancel leaves the selection untouched', async () => {
  const { dialog, choose } = await review(true)
  expect(dialog.getAllByRole('listitem').map((item) => item.textContent)).toEqual(
    hikes.map((hike) => hike.name),
  )
  expect(dialog.queryByRole('checkbox')).not.toBeInTheDocument()
  await expect(choose('Cancel')).resolves.toBeNull()
})

test('withdrawal acknowledges the complete observed set', async () => {
  const { choose } = await review(true)
  await expect(choose('Convert to draft')).resolves.toEqual({
    published: false,
    revision: 'observed',
    hike_ids: ['one', 'two'],
  })
})

test.each([0, 1, 2])('publish only %i individually selected drafts', async (count) => {
  const { dialog, choose } = await review(false)
  for (const [index, hike] of hikes.entries()) {
    const checkbox = dialog.getByRole('checkbox', { name: hike.name })
    expect(checkbox).not.toBeChecked()
    if (index < count) {
      fireEvent.click(checkbox)
      expect(checkbox).toBeChecked()
    }
  }
  await expect(choose('Publish location')).resolves.toEqual({
    published: true,
    revision: 'observed',
    hike_ids: hikes.slice(0, count).map((hike) => hike.id),
  })
})

test('empty publication list omits the linked section', async () => {
  const { dialog, choose } = await review(false, [])
  expect(dialog.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(dialog.queryByText(/linked hikes/)).not.toBeInTheDocument()
  await expect(choose('Publish location')).resolves.toEqual({
    published: true,
    revision: 'observed',
    hike_ids: [],
  })
})
