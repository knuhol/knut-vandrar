import { act, renderHook } from '@testing-library/react'

import { useEditorRead } from '@/app/admin/ui/useEditorRead'

test('serial polling accepts slow successes, suspends while hidden and recovers after timeout', async () => {
  jest.useFakeTimers()
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const signals: AbortSignal[] = []
  const calls: ReturnType<typeof Promise.withResolvers<string>>[] = []
  const read = jest.fn((signal: AbortSignal) => {
    signals.push(signal)
    const request = Promise.withResolvers<string>()
    calls.push(request)
    signal.addEventListener(
      'abort',
      () => {
        request.reject(signal.reason)
      },
      { once: true },
    )

    return request.promise
  })
  try {
    const { result, rerender } = renderHook(({ load }) => useEditorRead(load, 3500), {
      initialProps: { load: read as typeof read | undefined },
    })
    await act(() => jest.advanceTimersByTimeAsync(4500))
    expect(read).toHaveBeenCalledTimes(1)
    expect(signals[0].aborted).toBe(false)
    await act(async () => {
      calls[0].resolve('first result')
      await calls[0].promise
    })
    expect(result.current.data).toBe('first result')
    await act(() => jest.advanceTimersByTimeAsync(3500 + 5000))
    expect(read).toHaveBeenCalledTimes(2)
    expect(signals[1].aborted).toBe(false)
    await act(async () => {
      calls[1].resolve('second result')
      await calls[1].promise
    })
    expect(result.current.data).toBe('second result')
    hidden.mockReturnValue(true)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(() => jest.advanceTimersByTimeAsync(6000))
    expect(read).toHaveBeenCalledTimes(2)
    hidden.mockReturnValue(false)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(read).toHaveBeenCalledTimes(3)
    await act(() => jest.advanceTimersByTimeAsync(12_000))
    expect(signals[2].aborted).toBe(true)
    expect(result.current.error).toBe('Read timed out')
    expect(result.current.data).toBe('second result')
    await act(() => jest.advanceTimersByTimeAsync(3500))
    await act(async () => {
      calls[3].resolve('recovered')
      await calls[3].promise
    })
    expect(result.current.data).toBe('recovered')
    await act(() => jest.advanceTimersByTimeAsync(3500))
    rerender({ load: undefined })
    expect(signals[4].aborted).toBe(true)
    expect(result.current.data).toBeUndefined()
  } finally {
    hidden.mockRestore()
    jest.useRealTimers()
  }
})
