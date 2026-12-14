import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BulkWandActions } from '@/app/admin/ui/BulkWandActions/BulkWandActions'
import { confirmAdmin } from '@/admin/confirm'

jest.mock('@/admin/confirm', () => ({ confirmAdmin: jest.fn() }))

const confirm = jest.mocked(confirmAdmin)
const enable = () => screen.getByRole('button', { name: 'Enable all wands' })
const disable = () => screen.getByRole('button', { name: 'Disable all wands' })
const silentApply = () => Promise.resolve()

beforeEach(() => {
  confirm.mockReset()
})

test('derives action availability from the entire scope and guards unsaved work', () => {
  const view = (states: boolean[], blocked = false) => (
    <BulkWandActions
      scope="stages"
      apply={silentApply}
      states={states}
      blocked={blocked}
      dirty={blocked}
    />
  )
  const { rerender } = render(view([]))
  expect(enable()).toBeDisabled()
  expect(disable()).toBeDisabled()
  rerender(view([true, true]))
  expect(enable()).toBeDisabled()
  expect(disable()).toBeEnabled()
  rerender(view([false, false]))
  expect(enable()).toBeEnabled()
  expect(disable()).toBeDisabled()
  rerender(view([true, false]))
  expect(enable()).toBeEnabled()
  expect(disable()).toBeEnabled()
  rerender(view([true, false], true))
  expect(enable()).toBeDisabled()
  expect(disable()).toBeDisabled()
  expect(screen.getByText('Save or discard your changes before updating all wands.')).toBeVisible()
})

test('waits for confirmation and transfers focus after server acknowledgement', async () => {
  confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  let acknowledge: (() => void) | undefined
  const apply = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve
      }),
  )
  const view = (states: boolean[]) => (
    <BulkWandActions scope="stages" apply={apply} states={states} blocked={false} dirty={false} />
  )
  const { rerender } = render(view([false, false]))
  fireEvent.click(enable())
  await act(() => Promise.resolve())
  expect(apply).not.toHaveBeenCalled()
  fireEvent.click(enable())
  await waitFor(() => {
    expect(apply).toHaveBeenCalledWith(true)
  })
  expect(enable()).toBeDisabled()
  expect(disable()).toBeDisabled()
  expect(screen.getByRole('progressbar')).toBeVisible()
  rerender(view([true, true]))
  act(() => {
    acknowledge?.()
  })
  await waitFor(() => {
    expect(disable()).toHaveFocus()
  })
  expect(enable()).toBeDisabled()
})

test('keeps the previous action available and displays a single inline error', async () => {
  confirm.mockResolvedValue(true)
  const apply = jest.fn().mockRejectedValue(new Error('Please retry the overnight update.'))
  render(
    <BulkWandActions
      scope="overnightStays"
      apply={apply}
      states={[true, false]}
      blocked={false}
      dirty={false}
    />,
  )
  fireEvent.click(disable())
  expect(await screen.findByText('Please retry the overnight update.')).toBeVisible()
  expect(confirm).toHaveBeenCalledWith('disableStayWands', expect.stringContaining('stay register'))
  expect(apply).toHaveBeenCalledWith(false)
  expect(enable()).toBeEnabled()
  expect(disable()).toHaveFocus()
})
