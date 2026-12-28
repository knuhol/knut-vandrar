import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Discovery } from '@/app/[locale]/locations/Discovery'
import type { CollectionLocation } from '@/app/[locale]/locations/LocationMap'
import { FocusIndicator } from '@/components/FocusIndicator'
import { LocationPhoto } from '@/components/LocationCard/LocationCard'
import { messages } from '@/i18n/messages'

jest.mock('@/app/[locale]/locations/LocationMap', () => ({
  LocationCollectionMap: ({ excluded }: { excluded: Set<string> }) => (
    <output>{[...excluded].join(',')}</output>
  ),
}))

function exampleLocation(id: string): CollectionLocation {
  return {
    terrain: null,
    waymarking: null,
    cover_url: '',
    cover_id: null,
    area_m2: null,
    flags: [],
    location: {
      id,
      name: id,
      kind: 'trail',
      published: true,
      country_codes: [],
      hiking_months: null,
      ratings: null,
      water_sources_status: 'unknown',
      water_sources: [],
      overnight_options_status: 'unknown',
      overnight_options: [],
    },
  }
}

beforeEach(() => {
  globalThis.ResizeObserver = class {
    observe = jest.fn()
    unobserve = jest.fn()
    disconnect = jest.fn()
  }
  window.matchMedia = jest.fn().mockReturnValue({
    matches: true,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })
})

test.each(['mountain', 'lowland', null] as const)(
  'shows the terrain artwork for drafts with terrain %s',
  (terrain) => {
    const item = exampleLocation('A')
    item.location.published = false
    item.terrain = terrain
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <LocationPhoto item={item} />
        <LocationPhoto item={item} hero />
      </NextIntlClientProvider>,
    )
    const images = container.querySelectorAll('picture img')
    expect(images).toHaveLength(2)
    for (const image of images) {
      const source = image.getAttribute('src') ?? ''
      expect(source).toContain('/api/hikes/fallback/cover-image')
      expect(source.includes('terrain=mountain')).toBe(terrain === 'mountain')
    }
  },
)

test('coalesces ongoing changes, ignores superseded matches and rolls back only the failed selection', async () => {
  jest.useFakeTimers()
  const older = Promise.withResolvers<Response>()
  const request = jest
    .fn<Promise<Response>, Parameters<typeof fetch>>()
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            id: 'A',
            failures: [
              { criterion: 'water_sources', reason: 'unavailable', missing: ['shop', 'natural'] },
              { criterion: 'hiking_months', reason: 'unavailable', missing: [1] },
            ],
          },
        ]),
    } as Response)
    .mockResolvedValueOnce({ ok: false } as Response)
  globalThis.fetch = request
  const items = ['A', 'B'].map((id) => exampleLocation(id))
  const { unmount } = render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Discovery items={items}>{null}</Discovery>
    </NextIntlClientProvider>,
  )
  const card = screen.getByRole('link', { name: 'A' })
  const photo = card.querySelector('img')
  expect(photo).toBeInTheDocument()
  const click = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))
  const flush = () =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(200)
    })
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  click('Tap water')
  click('Natural water sources')
  click('Tap water')
  expect(request).not.toHaveBeenCalled()
  await flush()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][0]).toContain('water_sources=natural')
  click('Bottled water (paid)')
  fireEvent.click(screen.getByRole('button', { name: 'Season' }))
  click('January')
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await flush()
  await act(() => {
    older.resolve({ ok: true, json: () => Promise.resolve([]) } as Response)
    return Promise.resolve()
  })
  expect(screen.getByRole('status')).toHaveTextContent('A')
  expect(screen.getAllByRole('link')[0]).toHaveAccessibleName('B')
  expect(screen.getAllByRole('link')[1]).toBe(card)
  expect(card.querySelector('img')).toBe(photo)
  expect(card).toHaveAttribute('aria-disabled', 'true')
  expect(card).toHaveAttribute('tabindex', '-1')
  expect(card).toHaveAccessibleDescription(
    /Natural water sources.*Bottled water \(paid\).*January.*Out of season/,
  )
  click('Tap water')
  await flush()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByRole('checkbox', { name: 'Tap water' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Bottled water (paid)' })).toBeChecked()
  expect(screen.getByRole('status')).toHaveTextContent('A')
  expect(fireEvent.click(card)).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  await flush()
  expect(screen.getAllByRole('link')[0]).toBe(card)
  expect(card.querySelector('img')).toBe(photo)
  expect(card).not.toHaveAttribute('aria-disabled')
  expect(card).not.toHaveAttribute('aria-describedby')
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  click('Tap water')
  unmount()
  await flush()
  expect(request).toHaveBeenCalledTimes(3)
  jest.useRealTimers()
})

test('switches the whole results grid and remembers a manual view with distinct rating values', () => {
  const first = exampleLocation('A')
  first.location.ratings = { facilities: 5, maintenance: 0, resupplies: -1, difficulty: 4 }
  const page = (
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Discovery items={[first, exampleLocation('B')]}>{null}</Discovery>
    </NextIntlClientProvider>
  )
  const { unmount } = render(page)
  const cards = screen.getAllByRole('link')
  const bodies = cards.map((card) => card.querySelector('[data-location-body]'))
  for (const body of bodies) {
    expect(body).toHaveAttribute('data-location-body', 'practical')
  }
  fireEvent.click(screen.getByRole('radio', { name: 'Ratings' }))
  for (const body of bodies) {
    expect(body).toHaveAttribute('data-location-body', 'ratings')
  }
  expect(cards[0]).toHaveTextContent('2.5 out of 5 stars')
  expect(cards[0]).toHaveTextContent('0 out of 5 stars')
  expect(cards[0]).toHaveTextContent('Not applicable')
  expect(cards[0]).toHaveTextContent('Unrated')
  unmount()
  render(page)
  expect(screen.getByRole('radio', { name: 'Ratings' })).toBeChecked()
  expect(screen.getByRole('link', { name: 'A' }).parentElement).toHaveStyle(
    '--location-card-turn: 180deg',
  )
  window.localStorage.clear()
})

test('hands off the phone selector after a client-side mount', () => {
  jest.useFakeTimers()
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })

  try {
    render(
      <NextIntlClientProvider locale="en" messages={messages.en}>
        <Discovery items={[exampleLocation('A')]}>{null}</Discovery>
      </NextIntlClientProvider>,
    )
    const inline = screen.getByRole('radiogroup', { name: 'Card view' })
    const placement = inline.parentElement?.parentElement
    if (!placement) {
      throw new Error('Missing inline selector placement')
    }
    const position = jest.spyOn(placement, 'getBoundingClientRect')
    jest
      .spyOn(screen.getByRole('region'), 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 390, 3000))

    function scrollToAnchorTop(top: number) {
      position.mockReturnValue(new DOMRect(0, top, 100, 52))
      act(() => {
        fireEvent.scroll(window)
        jest.advanceTimersToNextFrame()
      })
    }

    scrollToAnchorTop(-60)
    expect(inline).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('radiogroup', { name: 'Card view' })).not.toBe(inline)

    scrollToAnchorTop(100)
    expect(screen.getByRole('radiogroup', { name: 'Card view' })).toBe(inline)
  } finally {
    jest.useRealTimers()
  }
})

test('Automatic counts down during card hover and restarts after interacting with controls', async () => {
  jest.useFakeTimers()
  const { unmount } = render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <FocusIndicator />
      <Discovery items={[exampleLocation('A')]}>{null}</Discovery>
    </NextIntlClientProvider>,
  )

  try {
    const automatic = screen.getByRole('radio', { name: 'Automatic' })
    const card = screen.getByRole('link', { name: 'A' })
    const grid = card.parentElement as HTMLDivElement
    const body = card.querySelector('[data-location-body]')
    const animate = jest.fn((_frames: Keyframe[], { duration }: { duration: number }) => {
      const animation = {
        onfinish: null as (() => void) | null,
        cancel() {
          window.clearTimeout(timer)
        },
      }
      const timer = window.setTimeout(() => {
        animation.onfinish?.()
      }, duration)

      return animation
    })
    Object.defineProperty(grid, 'animate', { value: animate })
    async function wait(milliseconds: number) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(milliseconds)
      })
    }
    function movePointer(target: HTMLElement) {
      fireEvent(
        target,
        Object.assign(new Event('pointermove', { bubbles: true }), {
          pointerType: 'mouse',
          movementX: 1,
        }),
      )
    }

    fireEvent.pointerDown(automatic)
    act(() => {
      automatic.focus()
    })
    fireEvent.click(automatic)
    expect(grid).toHaveAttribute('data-card-view-automatic', 'true')
    expect(animate).toHaveBeenCalledWith(
      [{ '--location-card-progress': '0' }, { '--location-card-progress': '1' }],
      { duration: 12_000, fill: 'forwards', easing: 'steps(12, end)' },
    )
    await wait(11_900)
    movePointer(card)
    await wait(60)
    fireEvent.scroll(document)
    fireEvent.pointerOver(card, { pointerType: 'mouse' })
    fireEvent.pointerMove(card, { pointerType: 'mouse', movementX: 0, movementY: 0 })
    await wait(39)
    expect(animate).toHaveBeenCalledTimes(1)
    expect(body).toHaveAttribute('data-location-body', 'practical')
    await wait(1)
    expect(automatic).toHaveFocus()
    expect(body).toHaveAttribute('data-location-body', 'ratings')

    fireEvent.keyDown(automatic, { key: ' ' })
    await wait(12_000)
    expect(body).toHaveAttribute('data-location-body', 'ratings')
    act(() => {
      automatic.blur()
    })
    await wait(11_999)
    expect(body).toHaveAttribute('data-location-body', 'ratings')
    await wait(1)
    expect(body).toHaveAttribute('data-location-body', 'practical')

    await wait(11_900)
    movePointer(automatic)
    await wait(250)
    expect(body).toHaveAttribute('data-location-body', 'practical')
    movePointer(card)
    await wait(11_999)
    expect(body).toHaveAttribute('data-location-body', 'practical')
    await wait(1)
    expect(body).toHaveAttribute('data-location-body', 'ratings')

    fireEvent.click(screen.getByRole('radio', { name: 'Ratings' }))
    expect(grid).not.toHaveAttribute('data-card-view-automatic')
  } finally {
    unmount()
    jest.useRealTimers()
    window.localStorage.clear()
  }
})
