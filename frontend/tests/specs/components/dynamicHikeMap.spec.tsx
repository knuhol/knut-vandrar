import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { progress, route } from '../../support/hikeMap'
import type { PlannedMap, TrackingProgress, TrackingReplay } from '@/api/tracking'
import { DynamicHikeMap } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/DynamicHikeMap'
import { PublishActivityContext } from '@/components/HikeActivity'
import { messages } from '@/i18n/messages'

jest.mock('@/config/breakpoints', () => ({ responsiveMedia: { tablet: '(min-width: 641px)' } }))

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

const mockReadProgress = jest.fn<
  Promise<{ ok: boolean; status?: number; json?: () => Promise<TrackingProgress> }>,
  unknown[]
>()
const mockReadPlannedMap = jest.fn<
  Promise<{ status: number; json?: () => Promise<PlannedMap> }>,
  unknown[]
>()
jest.mock('@/api/tracking', () => ({
  overnightsClient: () => () => Promise.resolve([]),
  trackingClient: () => ({
    '/api/hikes/{hike_id}/planned-map': {
      get: (...args: unknown[]) => mockReadPlannedMap(...args),
    },
    '/api/hikes/{hike_id}/tracking-progress': {
      get: (...args: unknown[]) => mockReadProgress(...args),
    },
  }),
}))

jest.mock('@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/RouteMap', () => ({
  RouteMap: ({
    progress,
    stalePosition,
    completed,
    aborted,
    route,
    overlay,
    replayControl,
  }: {
    progress?: TrackingProgress
    stalePosition?: boolean
    completed?: boolean
    aborted?: boolean
    route: PlannedMap
    overlay?: React.ReactNode
    replayControl?: React.ReactNode
  }) => (
    <div
      data-testid="test-viewport"
      data-stale={stalePosition}
      data-completed={completed}
      data-aborted={aborted}
      data-has-stop={Boolean(route.stop)}
    >
      {progress?.position?.coordinates.join(',')}
      {overlay}
      {replayControl}
    </div>
  ),
}))

function renderLive(plannedMap = route, locale: keyof typeof messages = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages[locale]}>
      <DynamicHikeMap
        hikeId="example-hike"
        route={plannedMap}
        overnightStays={[]}
        timeZone="UTC"
        ongoing
      />
    </NextIntlClientProvider>,
  )
}

test.each([
  ['en', '12.5 km'],
  ['sv', '12,5 km'],
  ['cs', '12,5 km'],
] as const)(
  'shows the live distance with its unit for an unplanned hike in %s',
  async (locale, distance) => {
    const read = Promise.withResolvers<TrackingProgress>()
    const json = jest.fn(() => read.promise)
    mockReadProgress.mockResolvedValueOnce({ ok: true, json })
    renderLive({ ...route, lines: [], total: 0 }, locale)

    await act(async () => {
      read.resolve({ ...progress(12_500, 15.01), remaining: 0, percentage: 0 })
      await read.promise
    })
    expect(json).toHaveBeenCalledTimes(1)
    expect(screen.getByText(distance)).toBeVisible()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  },
)

test.each([false, true])(
  'an aborted hike uses solid route styling during replay (%s)',
  async (replaying) => {
    await act(() => {
      render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
          <DynamicHikeMap
            hikeId="example-hike"
            route={{
              ...route,
              hike_status: 'aborted',
              stop: { coordinates: [15.02, 59], line: 0, edge: 0 },
            }}
            overnightStays={[]}
            timeZone="UTC"
            replay={
              replaying
                ? {
                    start: '2026-09-17T10:30:00Z',
                    end: '2026-09-17T12:30:00Z',
                    progress: progress(500, 15.01),
                    overnight_stays: [],
                  }
                : undefined
            }
          />
        </NextIntlClientProvider>,
      )
      return Promise.resolve()
    })
    const viewport = screen.getByTestId('test-viewport')
    expect(viewport).toHaveAttribute('data-aborted', String(!replaying))
    expect(viewport).toHaveAttribute('data-has-stop', String(!replaying))
  },
)

test('historical replay refreshes KML progress through the website origin', async () => {
  const replay: TrackingReplay = {
    start: '2026-09-17T10:30:00Z',
    end: '2026-09-17T12:30:00Z',
    progress: progress(500, 15.01),
    overnight_stays: [],
  }
  const fetchReplay = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ...replay, progress: progress(1000, 15.02) }),
    } as Response)
  globalThis.fetch = fetchReplay
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
      <DynamicHikeMap
        hikeId="example-hike"
        route={route}
        overnightStays={[]}
        timeZone="UTC"
        replay={replay}
      />
    </NextIntlClientProvider>,
  )

  expect(await screen.findByText('15.02,59')).toBeVisible()
  expect(fetchReplay.mock.calls[0]?.[0]).toMatch(
    /^\/api\/hikes\/example-hike\/replay\?at=2026-09-17T10%3A30%3A/,
  )
})

test('the operational map publishes fresh tracking to the public badges', async () => {
  const replay = { status: 'running', time: '2026-09-17T10:35:00Z', speed: 60 } as const
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(replay) })
  mockReadProgress.mockResolvedValueOnce({
    ok: true,
    json: () =>
      Promise.resolve({
        ...progress(500, 15.01),
        latest_recorded_at: '2026-09-17T10:30:00Z',
        operational_replay: replay,
      }),
  })
  const publish = jest.fn()
  await act(() => {
    render(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
        <PublishActivityContext.Provider value={publish}>
          <DynamicHikeMap
            hikeId="example-hike"
            hikeSlug="replay-hike"
            route={route}
            overnightStays={[]}
            timeZone="UTC"
            operational={replay}
            ongoing
          />
        </PublishActivityContext.Provider>
      </NextIntlClientProvider>,
    )
    return Promise.resolve()
  })
  expect(publish).toHaveBeenLastCalledWith({ slug: 'replay-hike', sending: true, replay: false })
})

test('refreshes progress in place', async () => {
  jest.useFakeTimers()
  try {
    mockReadProgress
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(500, 15.01)) })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(1000, 15.02)) })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    const viewport = screen.getByTestId('test-viewport')
    expect(viewport).toHaveTextContent('15.01,59')
    const stats = screen.getByRole('button', { name: 'Hike statistics' })
    expect(stats).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('/ 2 km').parentElement).toHaveTextContent(/^1\s*\/ 2 km$/)
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '25')
    fireEvent.click(stats)
    expect(stats).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('progressbar', { hidden: true })).not.toBeVisible()
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000)
    })
    expect(screen.getByTestId('test-viewport')).toBe(viewport)
    expect(viewport).toHaveTextContent('15.02,59')
    expect(stats).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(stats)
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '50')
  } finally {
    jest.useRealTimers()
  }
})

test('loads final stage status when the hike ends during a live visit', async () => {
  jest.useFakeTimers()
  try {
    mockReadProgress
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(500, 15.01)) })
      .mockResolvedValueOnce({ ok: false, status: 404 })
    mockReadPlannedMap.mockResolvedValueOnce({
      status: 200,
      json: () => Promise.resolve({ ...route, hike_status: 'completed' }),
    })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    const viewport = screen.getByTestId('test-viewport')
    expect(viewport).toHaveAttribute('data-completed', 'false')
    await act(() => jest.advanceTimersByTimeAsync(30_000))
    expect(mockReadPlannedMap).toHaveBeenCalledTimes(1)
    expect(viewport).toHaveAttribute('data-completed', 'true')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  } finally {
    mockReadProgress.mockReset()
    mockReadPlannedMap.mockReset()
    jest.useRealTimers()
  }
})

test('keeps the last position during a failed refresh and recovers on the next poll', async () => {
  jest.useFakeTimers()
  try {
    mockReadProgress
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(500, 15.01)) })
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(1000, 15.02)) })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })

    await act(() => jest.advanceTimersByTimeAsync(30_000))
    expect(screen.getByTestId('test-viewport')).toHaveTextContent('15.01,59')
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '25')

    await act(() => jest.advanceTimersByTimeAsync(30_000))
    expect(screen.getByTestId('test-viewport')).toHaveTextContent('15.02,59')
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '50')
  } finally {
    jest.useRealTimers()
  }
})

test('keeps a stale marker visible until a freshly recorded fix arrives', async () => {
  jest.useFakeTimers({ now: new Date('2026-09-17T11:00:00Z') })
  try {
    mockReadProgress
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ...progress(500, 15.01),
            latest_recorded_at: '2026-09-17T10:30:00Z',
            current_walking_metres_per_hour: 3400,
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ...progress(1000, 15.02),
            latest_recorded_at: '2026-09-17T11:00:25Z',
            tracking_interval_minutes: 10,
            current_walking_metres_per_hour: 0,
          }),
      })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    const viewport = screen.getByTestId('test-viewport')
    expect(viewport).toHaveAttribute('data-stale', 'true')
    expect(viewport).toHaveTextContent('15.01,59')
    expect(viewport).toHaveTextContent('Last update: 30 minutes ago')
    expect(screen.queryByText(/Walking speed/)).not.toBeInTheDocument()
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000)
    })
    expect(viewport).toHaveAttribute('data-stale', 'false')
    expect(viewport).toHaveTextContent('15.02,59')
    expect(screen.getByText('Next expected update: 0 / 10 min')).toBeVisible()
    expect(screen.getByText('Walking speed')).toBeVisible()
    expect(screen.getByText('0.0 km/h')).toBeVisible()
  } finally {
    jest.useRealTimers()
  }
})

test.each([
  ['2026-09-17T11:29:59.999Z', '59 minutes'],
  ['2026-09-17T11:30:00.000Z', '1 hour 0 minutes'],
  ['2026-09-17T14:55:59.999Z', '4 hours 25 minutes'],
  ['2026-09-18T10:29:59.999Z', '23 hours 59 minutes'],
  ['2026-09-18T10:30:00.000Z', '1 day 0 hours'],
])('formats elapsed time at %s', async (now, expected) => {
  jest.useFakeTimers({ now: new Date(now) })
  try {
    const halfway = { ...progress(1000, 15.02), first_recorded_at: '2026-09-17T10:30:00Z' }
    mockReadProgress.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(halfway) })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    expect(screen.getByText(expected)).toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

test('shows the time estimate as soon as average progress is available', async () => {
  jest.useFakeTimers({ now: new Date('2026-09-20T10:29:00Z') })
  try {
    const halfway = { ...progress(1000, 15.02), first_recorded_at: '2026-09-17T10:30:00Z' }
    mockReadProgress.mockResolvedValue({ ok: true, json: () => Promise.resolve(halfway) })
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    expect(screen.getByText('2 days 23 hours')).toBeInTheDocument()
    expect(screen.queryByText(messages.en.Site.map.details.average)).not.toBeInTheDocument()
    expect(screen.queryByText(/Estimated time left/)).not.toBeInTheDocument()

    const dayThree = {
      ...halfway,
      average_metres_per_day: 750,
    }
    mockReadProgress.mockResolvedValue({ ok: true, json: () => Promise.resolve(dayThree) })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000)
    })
    expect(screen.getByText('2 days 23 hours')).toBeInTheDocument()
    expect(screen.getByText(messages.en.Site.map.details.average)).toBeInTheDocument()
    expect(screen.getByText(/Estimated time left/)).toBeInTheDocument()
    expect(screen.getByText('1 km/day')).toBeInTheDocument()
    expect(screen.getByText('3 days')).toBeInTheDocument()

    mockReadProgress.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ...dayThree, ...progress(1300, 15.026) }),
    })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000)
    })
    expect(screen.getByText('2 days')).toBeInTheDocument()

    mockReadProgress.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({ ...dayThree, ...progress(1900, 15.038), walking_metres_per_hour: 50 }),
    })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000)
    })
    expect(screen.getByText('1 km/day')).toBeInTheDocument()
    expect(screen.getByText('2 h 30 m')).toBeInTheDocument()
    expect(screen.getByText('Walking time left')).toBeInTheDocument()
    expect(screen.queryByText('Estimated time left')).not.toBeInTheDocument()
  } finally {
    mockReadProgress.mockReset()
    jest.useRealTimers()
  }
})

test('updates the tracking interval readout as the latest point ages', async () => {
  jest.useFakeTimers({ now: new Date('2026-09-17T10:45:00Z') })
  try {
    const point = {
      ...progress(500, 15.01),
      latest_recorded_at: '2026-09-17T10:30:00Z',
      tracking_interval_minutes: 10,
    }
    mockReadProgress
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(point) })
      .mockRejectedValue(new Error('Network unavailable'))
    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    const normal = screen.getByText('Next expected update: 15 / 10 min')
    expect(normal.closest('[data-freshness]')).toHaveAttribute('data-freshness', 'recent')
    expect(screen.queryByText('Tracking update overdue')).not.toBeInTheDocument()

    await act(() => jest.advanceTimersByTimeAsync(60_000))
    expect(screen.getByText('Tracking update overdue')).toBeVisible()
    expect(screen.getByText('16 / 10 min').closest('[data-freshness]')).toHaveAttribute(
      'data-freshness',
      'overdue',
    )
    await act(() => jest.advanceTimersByTimeAsync(4 * 60_000))
    expect(screen.getByText('20 / 10 min').closest('[data-freshness]')).toHaveAttribute(
      'data-freshness',
      'overdue',
    )
    await act(() => jest.advanceTimersByTimeAsync(60_000))
    expect(screen.getByText('21 / 10 min').closest('[data-freshness]')).toHaveAttribute(
      'data-freshness',
      'stale',
    )
    await act(() => jest.advanceTimersByTimeAsync(10 * 60_000))
    expect(screen.getByText('31 / 10 min').closest('[data-freshness]')).toHaveAttribute(
      'data-freshness',
      'stale',
    )
  } finally {
    mockReadProgress.mockReset()
    jest.useRealTimers()
  }
})

test.each(['en', 'cs', 'sv'] as const)(
  'distinguishes missing tracking from a map load failure in %s and shows the first fix on refresh',
  async (locale) => {
    jest.useFakeTimers()
    try {
      mockReadProgress.mockReset()
      mockReadPlannedMap.mockReset()
      const firstRequest = Promise.withResolvers<TrackingProgress>()
      mockReadProgress
        .mockResolvedValueOnce({ ok: true, json: () => firstRequest.promise })
        .mockResolvedValue({ ok: true, json: () => Promise.resolve(progress(500, 15.01)) })
      mockReadPlannedMap.mockResolvedValue({ status: 200, json: () => Promise.resolve(route) })
      render(
        <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages[locale]}>
          <DynamicHikeMap hikeId="example-hike" overnightStays={[]} timeZone="UTC" ongoing />
        </NextIntlClientProvider>,
      )
      expect(screen.getByText(messages[locale].Site.map.mapLoadFailed)).toBeVisible()
      await act(async () => {
        firstRequest.resolve({
          ...progress(0, 0),
          status: 'unavailable',
          position: null,
          revision: '',
        })
        await firstRequest.promise
      })
      expect(screen.getByText(messages[locale].Site.map.trackingUnavailable)).toBeVisible()
      expect(screen.queryByText(messages[locale].Site.map.mapLoadFailed)).not.toBeInTheDocument()
      expect(mockReadPlannedMap).not.toHaveBeenCalled()
      await act(() => jest.advanceTimersByTimeAsync(30_000))
      expect(screen.getByTestId('test-viewport')).toHaveTextContent('15.01,59')
    } finally {
      mockReadProgress.mockReset()
      mockReadPlannedMap.mockReset()
      jest.useRealTimers()
    }
  },
)

describe('tracking and replay lifetimes', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    mockReadProgress.mockReset()
    mockReadPlannedMap.mockReset()
    jest.useRealTimers()
  })

  test('a missing replacement keeps the last fix until a definitive empty map', async () => {
    const changed = { ...progress(1000, 15.02), revision: 'new' }
    mockReadProgress
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(progress(500, 15.01)) })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(changed) })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(changed) })
      .mockResolvedValue({ ok: false, status: 503 })
    mockReadPlannedMap.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 204 })

    await act(() => {
      renderLive()
      return Promise.resolve()
    })
    await act(() => jest.advanceTimersByTimeAsync(30_000))
    expect(screen.getByTestId('test-viewport')).toHaveTextContent('15.01,59')
    await act(() => jest.advanceTimersByTimeAsync(30_000))
    expect(mockReadPlannedMap).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('test-viewport')).not.toBeInTheDocument()
  })

  test('progress requests never overlap and a late response cannot restart polling', async () => {
    const pending = Promise.withResolvers<{ ok: false; status: number }>()
    mockReadProgress.mockReturnValueOnce(pending.promise)
    const view = renderLive()
    const [{ signal }] = mockReadProgress.mock.calls[0] as [{ signal: AbortSignal }]

    await act(() => jest.advanceTimersByTimeAsync(90_000))
    expect(mockReadProgress).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(signal.aborted).toBe(true)
    pending.resolve({ ok: false, status: 404 })
    await act(() => jest.advanceTimersByTimeAsync(60_000))
    expect(mockReadProgress).toHaveBeenCalledTimes(1)
    expect(mockReadPlannedMap).not.toHaveBeenCalled()
  })

  test('an active operational replay survives a missing fix and rereads a rejected command', async () => {
    const session = { status: 'running', time: '2026-09-17T10:35:00Z', speed: 60 } as const
    const requests = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation((_url, options) =>
        Promise.resolve(
          options?.method === 'POST'
            ? ({ ok: false, status: 401 } as Response)
            : ({ ok: true, json: () => Promise.resolve(session) } as Response),
        ),
      )
    globalThis.fetch = requests
    mockReadProgress.mockResolvedValue({ ok: false, status: 404 })
    await act(() => {
      render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
          <DynamicHikeMap
            hikeId="example-hike"
            route={route}
            overnightStays={[]}
            timeZone="UTC"
            operational={session}
            ongoing
          />
        </NextIntlClientProvider>,
      )
      return Promise.resolve()
    })

    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
      return Promise.resolve()
    })
    expect(screen.getByText('Sign in to administration to control playback.')).toBeVisible()
    expect(requests.mock.calls.map(([, options]) => options?.method ?? 'GET')).toEqual([
      'GET',
      'POST',
      'GET',
    ])
    expect(mockReadProgress).toHaveBeenCalledTimes(2)
    expect(mockReadPlannedMap).not.toHaveBeenCalled()
  })

  test('historical replay holds the paused time through a speed change and stops at the end', async () => {
    const replay = {
      start: '2026-09-17T10:30:00Z',
      end: '2026-09-17T12:30:00Z',
      progress: progress(500, 15.01),
      overnight_stays: [],
    }
    const requests = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue({ ok: true, json: () => Promise.resolve(replay) } as Response)
    globalThis.fetch = requests
    await act(() => {
      render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
          <DynamicHikeMap
            hikeId="example-hike"
            route={route}
            overnightStays={[]}
            timeZone="UTC"
            replay={replay}
          />
        </NextIntlClientProvider>,
      )
      return Promise.resolve()
    })

    const click = (name: string) =>
      act(() => {
        fireEvent.click(screen.getByRole('button', { name }))
        return Promise.resolve()
      })
    await act(() => jest.advanceTimersByTimeAsync(500))
    await click('Pause')
    const paused = requests.mock.calls.at(-1)?.[0]
    await act(() => jest.advanceTimersByTimeAsync(4000))
    await click('Faster')
    expect(requests.mock.calls.at(-1)?.[0]).toBe(paused)
    await click('Resume')
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled()
    expect(requests.mock.calls.at(-1)?.[0]).toContain('12%3A30%3A00.000Z')
    const count = requests.mock.calls.length
    await act(() => jest.advanceTimersByTimeAsync(3000))
    expect(requests).toHaveBeenCalledTimes(count)
  })
})
