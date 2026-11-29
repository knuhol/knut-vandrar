import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Map } from 'maplibre-gl'
import { NextIntlClientProvider } from 'next-intl'

import { MapCameraControls } from '@/app/[locale]/hikes/[slug]/components/DynamicHikeMap/MapCameraControls'
import { messages } from '@/i18n/messages'
import { motionDuration } from '@/navigation/motion'

jest.mock('@/navigation/motion', () => ({ motionDuration: jest.fn(() => 500) }))

test('keeps zoom available without gestures and closes the disclosure with Escape', () => {
  const unsubscribe = jest.fn()
  const zoomIn = jest.fn()
  const zoomOut = jest.fn()
  const map = {
    on: () => ({ unsubscribe }),
    getBearing: () => 0,
    zoomIn,
    zoomOut,
  } as unknown as Map

  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
      <MapCameraControls map={map} />
    </NextIntlClientProvider>,
  )

  const zoom = screen.getByRole('button', { name: 'Zoom' })
  expect(zoom).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(zoom)
  expect(zoom).toHaveAttribute('aria-expanded', 'true')

  const increase = screen.getByRole('button', { name: 'Zoom in' })
  const decrease = screen.getByRole('button', { name: 'Zoom out' })
  fireEvent.click(increase)
  fireEvent.click(decrease)
  expect(zoomIn).toHaveBeenCalledTimes(1)
  expect(zoomOut).toHaveBeenCalledTimes(1)

  act(() => {
    decrease.focus()
  })
  expect(fireEvent.keyDown(decrease, { key: 'Escape' })).toBe(false)
  expect(zoom).toHaveFocus()
  expect(zoom).toHaveAttribute('aria-expanded', 'false')
  expect(increase).not.toBeInTheDocument()
  expect(decrease).not.toBeInTheDocument()
})

test('updates the compass on rotation and animates a bearing-only reset with the motion preference', () => {
  let bearing = 0
  let rotate: (() => void) | undefined
  const unsubscribe = jest.fn()
  const resetNorth = jest.fn()
  const container = document.createElement('div')
  const map = {
    on: (_event: string, listener: () => void) => {
      rotate = listener
      return { unsubscribe }
    },
    getBearing: () => bearing,
    getContainer: () => container,
    resetNorth,
  } as unknown as Map

  const { unmount } = render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages.en}>
      <MapCameraControls map={map} />
    </NextIntlClientProvider>,
  )

  const compass = screen.getByRole('button', { name: 'Reset map to north-up' })
  act(() => {
    bearing = 45
    rotate?.()
  })
  expect(compass.querySelector('svg')).toHaveStyle({ rotate: '-45deg' })
  fireEvent.click(compass)
  expect(motionDuration).toHaveBeenCalledWith(container, '--duration-map-position')
  expect(resetNorth).toHaveBeenCalledWith({ duration: 500 })
  jest.mocked(motionDuration).mockReturnValueOnce(0)
  fireEvent.click(compass)
  expect(resetNorth).toHaveBeenLastCalledWith({ duration: 0 })
  unmount()
  expect(unsubscribe).toHaveBeenCalledTimes(1)
})
