import { act, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { HikeLiveBadge } from '@/app/[locale]/components/HikeLiveBadge/HikeLiveBadge'
import type { OngoingHike, TrackingProgress } from '@/api/tracking'
import { HikeActivityProvider } from '@/components/HikeActivityProvider'
import { OngoingHikeLink } from '@/components/Navigation/OngoingHikeLink'
import { REPLAY_REFRESH_MS } from '@/hiking/replay'
import { messages } from '@/i18n/messages'

const hike: OngoingHike = {
  id: 'ongoing-hike',
  slug: 'replay-hike',
  locale: 'cs',
  awaiting_departure: false,
}
const mockProgress = jest.fn<Promise<{ ok: boolean; json: () => Promise<TrackingProgress> }>, []>()
const mockRouter = { refresh: jest.fn() }

jest.mock('next/navigation', () => ({ useRouter: () => mockRouter, usePathname: () => '/en' }))

jest.mock('@/api/tracking', () => ({
  trackingClient: (_endpoint: string, adminPreview = false) => ({
    '/api/hikes/ongoing': {
      get: () =>
        Promise.resolve({ ok: true, json: () => Promise.resolve(adminPreview ? hike : null) }),
    },
    '/api/hikes/{hike_id}/tracking-progress': { get: () => mockProgress() },
  }),
}))

test('signed-in preview badges track fresh operational replay, pause, resume, and exhaustion off the map page', async () => {
  const recordedAt = '2026-04-30T12:00:00Z'
  const position = {
    coordinates: [15, 59],
    line: 0,
    edge: 0,
    distance: 500,
    offset: 0,
    recorded_at: recordedAt,
  }
  for (const status of ['running', 'paused', 'running', 'exhausted'] as const) {
    mockProgress.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          revision: 'route',
          status: 'active',
          position,
          latest_recorded_at: recordedAt,
          completed: 500,
          remaining: 1500,
          percentage: 25,
          backtracked: 0,
          operational_replay: { status, time: '2026-04-30T12:10:00Z', speed: 60 },
        }),
    })
  }
  jest.useFakeTimers({ now: Date.parse('2026-12-03T03:00:00Z') })
  try {
    await act(() => {
      render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
          <HikeActivityProvider locale="en" initialHike={hike} adminPreview>
            <OngoingHikeLink locale="en" />
            <HikeLiveBadge slug={hike.slug} />
            <HikeLiveBadge slug="another-hike" />
          </HikeActivityProvider>
        </NextIntlClientProvider>,
      )
      return Promise.resolve()
    })
    expect(screen.getByRole('link')).toHaveAttribute('href', '/cs/hiky/replay-hike')
    expect(screen.getAllByText('Live')).toHaveLength(1)
    await act(() => jest.advanceTimersByTimeAsync(REPLAY_REFRESH_MS))
    expect(screen.queryByText('Live')).not.toBeInTheDocument()
    await act(() => jest.advanceTimersByTimeAsync(REPLAY_REFRESH_MS))
    expect(screen.getAllByText('Live')).toHaveLength(1)
    await act(() => jest.advanceTimersByTimeAsync(REPLAY_REFRESH_MS))
    expect(screen.queryByText('Live')).not.toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

test('a renamed ongoing hike refreshes server destinations even when the ID is unchanged', async () => {
  mockRouter.refresh.mockClear()
  await act(() => {
    render(
      <HikeActivityProvider locale="en" initialHike={{ ...hike, slug: 'old-slug' }} adminPreview>
        <span />
      </HikeActivityProvider>,
    )
    return Promise.resolve()
  })
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1)
})
