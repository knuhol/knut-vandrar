import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Filters, useFilterLabels, type Criteria } from '@/app/[locale]/locations/Filters'
import { messages } from '@/i18n/messages'

function setup(rejectFirst = false) {
  globalThis.ResizeObserver = class {
    observe = jest.fn()
    unobserve = jest.fn()
    disconnect = jest.fn()
  }
  const applied = jest.fn()
  function Collection() {
    const [criteria, setCriteria] = useState<Criteria>({})
    return (
      <Filters
        labels={useFilterLabels()}
        criteria={criteria}
        apply={(next) => {
          applied(next)
          if (!rejectFirst || applied.mock.calls.length > 1) {
            setCriteria(next)
          }
        }}
      />
    )
  }
  render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Collection />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))

  return applied
}

test('applies changes with the popover open and keeps chips through collapse', () => {
  const applied = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tap water' }))
  expect(applied).toHaveBeenLastCalledWith({ water_sources: ['tap'] })
  expect(screen.getByRole('checkbox', { name: 'Bottled water (paid)' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Remove Tap water' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Accommodation' }))
  expect(applied).toHaveBeenLastCalledWith({ water_sources: ['tap'] })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Shelter' }))
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  expect(applied).toHaveBeenLastCalledWith({
    water_sources: ['tap'],
    overnight_options: ['shelter'],
  })
  expect(screen.getByRole('button', { name: 'Remove Shelter' })).toBeVisible()
  const clear = screen.getByRole('button', { name: 'Clear all' })
  clear.focus()
  fireEvent.click(clear)
  expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus()
  expect(applied).toHaveBeenLastCalledWith({})
})

test('removing a focused chip moves focus to the next chip, previous chip or Filters', () => {
  setup()
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  for (const option of screen.getAllByRole('checkbox')) {
    fireEvent.click(option)
  }
  const [first, middle, last] = screen.getAllByRole('button', { name: /^Remove / })
  first.focus()
  fireEvent.click(first)
  expect(middle).toHaveFocus()
  last.focus()
  fireEvent.click(last)
  expect(middle).toHaveFocus()
  fireEvent.click(middle)
  expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus()
})

test('lists natural water first even when it is selected last', () => {
  const applied = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  const options = screen.getAllByRole('checkbox')
  expect(options[0]).toHaveAccessibleName('Natural water sources')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Bottled water (paid)' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tap water' }))
  fireEvent.click(options[0])
  expect(applied).toHaveBeenLastCalledWith({ water_sources: ['natural', 'tap', 'shop'] })
  expect(screen.getAllByRole('button', { name: /^Remove / })[0]).toHaveAccessibleName(
    'Remove Natural water sources',
  )
})

test('all rating filters start at a half star and Any removes the threshold', () => {
  const applied = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Ratings' }))
  const difficulty = screen.getByRole('group', { name: 'Difficulty At most' })
  expect(screen.getAllByRole('slider')).toHaveLength(5)
  expect(screen.getAllByRole('button', { name: /any rating/ })).toHaveLength(5)
  expect(screen.queryByRole('button', { name: /0 stars/ })).not.toBeInTheDocument()
  fireEvent.change(within(difficulty).getByRole('slider'), { target: { value: '0.5' } })
  expect(applied).toHaveBeenLastCalledWith({ max_difficulty: ['1'] })
  expect(screen.getByRole('button', { name: 'Remove Difficulty ≤ 0.5 stars' })).toBeInTheDocument()
  fireEvent.click(within(difficulty).getByRole('button', { name: 'Difficulty – any rating' }))
  expect(applied).toHaveBeenLastCalledWith({})
})

test('navigation offers only waymarking and terrain and restores focus on dismissal', () => {
  const applied = setup()
  const navigation = screen.getByRole('button', { name: 'Waymarking and terrain' })
  fireEvent.click(navigation)
  const panel = within(screen.getByRole('group', { name: 'Waymarking and terrain' }))
  expect(panel.getAllByRole('group')).toHaveLength(2)
  expect(panel.getAllByRole('checkbox')).toHaveLength(3)
  expect(panel.getAllByRole('radio')).toHaveLength(3)
  fireEvent.click(panel.getByRole('checkbox', { name: 'Unmarked' }))
  fireEvent.click(panel.getByRole('radio', { name: 'Mountains' }))
  fireEvent.click(document.body)
  expect(navigation).toHaveFocus()
  expect(applied).toHaveBeenLastCalledWith({
    waymarking: ['waymarked', 'partly_waymarked'],
    terrain: ['mountain'],
  })
})

test('rating selectors expose half-star steps and clear the criterion at the keyboard origin', () => {
  const applied = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Ratings' }))
  const slider = screen.getByRole('slider', { name: 'Facilities At least' })
  expect(slider).toHaveAttribute('step', '0.5')
  expect(slider).toHaveAttribute('aria-valuetext', 'Any')
  fireEvent.change(slider, { target: { value: '2.5' } })
  expect(applied).toHaveBeenLastCalledWith({ min_facilities: ['5'] })
  fireEvent.change(slider, { target: { value: '0' } })
  expect(applied).toHaveBeenLastCalledWith({})
  expect(slider).toHaveAttribute('aria-valuetext', 'Any')
})

test('does not reapply a failed choice when switching to another panel', () => {
  const applied = setup(true)
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tap water' }))
  fireEvent.click(screen.getByRole('button', { name: 'Accommodation' }))
  expect(applied).toHaveBeenLastCalledWith({ water_sources: ['tap'] })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Shelter' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(applied).toHaveBeenLastCalledWith({ overnight_options: ['shelter'] })
})

test('reverting updates the open controls and pressing an already active Any skips changes', () => {
  const applied = setup()
  const water = screen.getByRole('button', { name: 'Water' })
  fireEvent.click(water)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tap water' }))
  fireEvent.click(water)
  fireEvent.click(water)
  const tap = screen.getByRole('checkbox', { name: 'Tap water' })
  fireEvent.click(tap)
  fireEvent.click(tap)
  fireEvent.click(screen.getByRole('button', { name: 'Ratings' }))
  fireEvent.click(screen.getByRole('button', { name: 'Difficulty – any rating' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(applied).toHaveBeenCalledTimes(3)
})
