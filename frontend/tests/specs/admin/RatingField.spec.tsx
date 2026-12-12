import { fireEvent, render, screen } from '@testing-library/react'
import { RatingField } from '@/app/admin/ui/RatingField/RatingField'

test('the rating control preserves half stars, zero, N/A and unrated values', () => {
  const change = jest.fn()
  const rating = (value: number | null) => (
    <RatingField label="Facilities" value={value} onChange={change} />
  )
  const { rerender } = render(rating(null))

  expect(screen.getByRole('button', { name: 'Unrated' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('radio', { name: '2.5 stars' }))
  expect(change).toHaveBeenLastCalledWith(5)

  rerender(rating(5))
  expect(screen.getByRole('radio', { name: '2.5 stars' })).toBeChecked()
  fireEvent.click(screen.getByRole('radio', { name: '3 stars' }))
  expect(change).toHaveBeenLastCalledWith(6)

  fireEvent.click(screen.getByRole('button', { name: 'Zero stars' }))
  expect(change).toHaveBeenLastCalledWith(0)
  rerender(rating(0))
  expect(screen.getByRole('button', { name: 'Zero stars' })).toHaveAttribute('aria-pressed', 'true')

  fireEvent.click(screen.getByRole('button', { name: 'Not applicable' }))
  expect(change).toHaveBeenLastCalledWith(-1)
  rerender(rating(-1))
  expect(screen.getByRole('button', { name: 'Not applicable' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  fireEvent.click(screen.getByRole('button', { name: 'Unrated' }))
  expect(change).toHaveBeenLastCalledWith(null)
})
