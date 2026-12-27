import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { Discovery } from '@/app/[locale]/locations/Discovery'
import type { MappedLocation } from '@/app/[locale]/locations/LocationMap'
import { messages } from '@/i18n/messages'

jest.mock('@/app/[locale]/locations/LocationMap', () => ({
  LocationMap: ({ excluded }: { excluded: Set<string> }) => (
    <output>{[...excluded].join(',')}</output>
  ),
}))
jest.mock('@/components/LocationCard/LocationCard', () => ({
  LocationCard: ({ item, exclusion }: { item: MappedLocation; exclusion?: React.ReactNode }) => (
    <article>
      {item.location.id}
      {exclusion}
    </article>
  ),
}))

test('coalesces ongoing changes, ignores superseded matches and rolls back only the failed selection', async () => {
  jest.useFakeTimers()
  globalThis.ResizeObserver = class {
    observe = jest.fn()
    unobserve = jest.fn()
    disconnect = jest.fn()
  }
  window.matchMedia = jest.fn().mockReturnValue({ matches: true })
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
            failures: [{ criterion: 'water_sources', reason: 'unavailable', missing: ['shop'] }],
          },
        ]),
    } as Response)
    .mockResolvedValueOnce({ ok: false } as Response)
  globalThis.fetch = request
  const items = ['A', 'B'].map((id) => ({ location: { id } })) as MappedLocation[]
  const { unmount } = render(
    <NextIntlClientProvider locale="en" messages={messages.en}>
      <Discovery items={items}>{null}</Discovery>
    </NextIntlClientProvider>,
  )
  const click = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))
  const flush = () =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(200)
    })
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  fireEvent.click(screen.getByRole('button', { name: 'Water' }))
  click('Tap water')
  click('Natural water')
  click('Tap water')
  expect(request).not.toHaveBeenCalled()
  await flush()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][0]).toContain('water_sources=natural')
  click('Bottled water')
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await flush()
  await act(() => {
    older.resolve({ ok: true, json: () => Promise.resolve([]) } as Response)
    return Promise.resolve()
  })
  expect(screen.getByRole('status')).toHaveTextContent('A')
  expect(screen.getAllByRole('article')[0]).toHaveTextContent('B')
  expect(screen.getAllByRole('article')[1]).toHaveTextContent('Bottled water')
  click('Tap water')
  await flush()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByRole('checkbox', { name: 'Tap water' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Bottled water' })).toBeChecked()
  expect(screen.getByRole('status')).toHaveTextContent('A')
  click('Tap water')
  unmount()
  await flush()
  expect(request).toHaveBeenCalledTimes(3)
  jest.useRealTimers()
})
