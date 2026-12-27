import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Filters, type Criteria } from '@/app/[locale]/locations/Filters'
import { messages } from '@/i18n/messages'

function setup() {
  globalThis.ResizeObserver = class {
    observe = jest.fn()
    unobserve = jest.fn()
    disconnect = jest.fn()
  }
  const applied = jest.fn()
  function Collection() {
    const [criteria, setCriteria] = useState<Criteria>({})
    return (
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <Filters
          countries={['SE']}
          criteria={criteria}
          apply={(next) => {
            applied(next)
            setCriteria(next)
          }}
        />
      </NextIntlClientProvider>
    )
  }
  render(<Collection />)
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))

  return applied
}

test('switches popovers while retaining uncommitted choices through collapse', () => {
  const applied = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tap water' }))
  expect(applied).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Accommodation' }))
  expect(applied).toHaveBeenLastCalledWith({ water_sources: ['tap'] })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Shelter' }))
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  expect(applied).toHaveBeenLastCalledWith({
    water_sources: ['tap'],
    overnight_options: ['shelter'],
  })
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  expect(applied).toHaveBeenLastCalledWith({})
})

test('zero is an active maximum and Any removes it', () => {
  const applied = setup()
  const ratings = screen.getByRole('button', { name: 'Ratings' })
  function choose(name: string) {
    fireEvent.click(ratings)
    const difficulty = screen.getByRole('group', { name: 'Difficulty At most' })
    expect(screen.getByRole('group', { name: 'Facilities At least' })).toBeInTheDocument()
    fireEvent.click(within(difficulty).getByRole('radio', { name }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(ratings).toHaveFocus()
  }
  choose('0')
  expect(applied).toHaveBeenLastCalledWith({ max_difficulty: ['0'] })
  expect(screen.getByRole('button', { name: 'Remove Difficulty ≤ 0 stars' })).toBeInTheDocument()
  choose('Any')
  expect(applied).toHaveBeenLastCalledWith({})
})
