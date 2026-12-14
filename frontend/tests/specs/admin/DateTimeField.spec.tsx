import { fireEvent, render, screen } from '@testing-library/react'

import { DateTimeField } from '@/app/admin/ui/DateTimeField'
import messages from '@/admin/messages/en.json'

describe('DateTimeField', () => {
  test('displays a stored UTC timestamp in the browser time zone', () => {
    render(
      <DateTimeField
        value="2026-07-15T12:34:56.123Z"
        label="Start time"
        required
        onChange={jest.fn()}
      />,
    )

    expect(screen.getByLabelText(/Start time/)).toHaveValue('2026-07-15T14:34:56.123')
    expect(screen.getByText(/Europe\/Stockholm/)).toBeInTheDocument()
  })

  test('saves edits as UTC and clears an optional value as null', () => {
    const onChange = jest.fn()
    render(<DateTimeField value={null} label="End time" required={false} onChange={onChange} />)
    const input = screen.getByLabelText('End time')

    fireEvent.change(input, { target: { value: '2026-01-15T13:34' } })
    expect(onChange).toHaveBeenLastCalledWith('2026-01-15T12:34:00.000Z')

    fireEvent.change(input, { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  test('rejects nonexistent daylight-saving times and recovers after correction', () => {
    const onChange = jest.fn()
    render(<DateTimeField value={null} label="Start time" required onChange={onChange} />)
    const input = screen.getByLabelText(/Start time/)

    fireEvent.change(input, { target: { value: '2026-03-29T02:30' } })
    expect(onChange).not.toHaveBeenCalled()
    expect(input).toBeInvalid()
    expect(screen.getByText(messages.persistence.dst)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: '2026-03-29T03:30' } })
    expect(onChange).toHaveBeenCalledWith('2026-03-29T01:30:00.000Z')
    expect(input).toBeValid()
    expect(screen.queryByText(messages.persistence.dst)).not.toBeInTheDocument()
  })
})

test('a new repeated time remains invalid through a remount until its occurrence is chosen', () => {
  const onChange = jest.fn()
  const onMalformed = jest.fn()
  const field = (value: string | null, key: number) => (
    <DateTimeField
      key={key}
      value={value}
      original={null}
      hikeZone="Europe/Stockholm"
      label="End time"
      required={false}
      onMalformed={onMalformed}
      onChange={onChange}
    />
  )
  const { rerender } = render(field(null, 0))
  const raw = '2026-10-25T02:31'
  fireEvent.change(screen.getByLabelText('End time', { selector: 'input' }), {
    target: { value: raw },
  })
  expect(onMalformed).toHaveBeenLastCalledWith(raw)
  expect(onChange).not.toHaveBeenCalled()
  rerender(field(raw, 1))
  expect(screen.getByLabelText('End time', { selector: 'input' })).toHaveValue(raw)
  expect(screen.getByLabelText('End time', { selector: 'input' })).toBeInvalid()
  expect(screen.getByRole('radiogroup', { name: /End time.*choose its UTC offset/i })).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: 'UTC+01:00' }))
  expect(onChange).toHaveBeenLastCalledWith('2026-10-25T01:31:00.000Z')
  rerender(field('2026-10-25T01:31:00.000Z', 1))
  expect(screen.getByLabelText('End time', { selector: 'input' })).toBeValid()
  expect(screen.getByRole('radio', { name: 'UTC+01:00' })).toBeChecked()
  fireEvent.click(screen.getByRole('radio', { name: 'UTC+02:00' }))
  expect(onChange).toHaveBeenLastCalledWith('2026-10-25T00:31:00.000Z')
})

test('rechecks a retained spring gap when the hike zone changes', () => {
  const change = jest.fn()
  const raw = '2026-03-29T02:30'
  const field = (zone: string, value: string) => (
    <DateTimeField
      value={value}
      original={null}
      hikeZone={zone}
      label="Start time"
      required={false}
      onChange={change}
    />
  )
  const { rerender } = render(field('Europe/Stockholm', raw))
  expect(screen.getByLabelText('Start time')).toBeInvalid()
  expect(change).not.toHaveBeenCalled()
  rerender(field('Europe/Helsinki', raw))
  expect(change).toHaveBeenLastCalledWith('2026-03-29T00:30:00.000Z')
  rerender(field('Europe/Helsinki', '2026-03-29T00:30:00.000Z'))
  expect(screen.getByLabelText('Start time')).toBeValid()
  expect(screen.getByLabelText('Start time')).toHaveValue(raw)
})
