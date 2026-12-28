import { fireEvent, render, screen } from '@testing-library/react'

import { AccessLog } from '@/app/admin/ui/ApiAccess/AccessLog'
import { AccessLogOptions, useAccessLogOptions } from '@/app/admin/ui/ApiAccess/AccessLogOptions'
import * as access from '@/app/admin/ui/ApiAccess/access'

jest.mock('@/app/admin/ui/ApiAccess/access', () => ({
  ...jest.requireActual<typeof access>('@/app/admin/ui/ApiAccess/access'),
  accessRequest: jest.fn(),
}))

function TestLog({ credentials, initial }: { credentials: access.Credential[]; initial: string }) {
  const options = useAccessLogOptions(credentials, initial)

  return (
    <>
      <AccessLogOptions options={options} />
      <AccessLog options={options} />
    </>
  )
}

test('a human can match a committed change to the client operation key', async () => {
  const operationKey = '1797210000.' + 'a'.repeat(32)
  jest.mocked(access.accessRequest).mockResolvedValue({
    items: [
      {
        id: 'server-request',
        operation_id: operationKey,
        environment: 'local',
        occurred_at: '2026-12-15T10:00:00Z',
        credential_name: 'Delivery',
        operation: 'update_hike_text',
        hike_name: 'Example hike',
        outcome: 'successful',
      },
    ],
    total: 1,
  })
  render(<TestLog credentials={[]} initial="" />)
  fireEvent.click(await screen.findByRole('button', { name: /Example hike/ }))
  expect(screen.getByText('Operation key')).toBeInTheDocument()
  expect(screen.getByText(operationKey)).toBeInTheDocument()
  expect(screen.getByText('server-request')).toBeInTheDocument()
})

test('pages the filtered access log with the admin page sizes and resets filters', async () => {
  const events = Array.from({ length: 24 }, (_, index) => ({
    id: 'event-' + String(index),
    occurred_at: '2026-12-15T10:00:00Z',
    credential_name: 'Selected',
    operation: 'update_hike_text',
    field: 'tagline',
    environment: 'local',
    hike_name: 'Hike ' + String(index + 1),
    outcome: 'successful',
  }))
  jest.mocked(access.accessRequest).mockImplementation((path) => {
    const params = new URLSearchParams(path.split('?')[1])
    const size = Number(params.get('page_size'))
    const offset = (Number(params.get('page')) - 1) * size
    const selected = params.has('credential_id') ? events.slice(0, 21) : events

    return Promise.resolve({ items: selected.slice(offset, offset + size), total: selected.length })
  })
  render(
    <TestLog
      credentials={[
        {
          id: 'selected',
          name: 'Selected',
          permissions: ['read_hikes'],
          created_at: '2026-11-01T10:00:00Z',
          revoked_at: '2026-12-15T10:00:00Z',
          last_used_at: null,
          expires_at: null,
        },
      ]}
      initial="selected"
    />,
  )
  expect(await screen.findByText('1–12 of 21 results')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('13–21 of 21 results')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }))
  await screen.findByText('1–12 of 21 results')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Items per page' }))
  fireEvent.click(await screen.findByRole('option', { name: '20' }))
  expect(await screen.findByText('1–20 of 21 results')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reset list' }))
  expect(await screen.findByText('1–20 of 24 results')).toBeInTheDocument()
})

test('List options validates date order and restores defaults in the dialog', async () => {
  jest.mocked(access.accessRequest).mockResolvedValue({ items: [], total: 0 })
  render(<TestLog credentials={[]} initial="" />)
  await screen.findByText('No access events yet.')
  fireEvent.click(screen.getByRole('button', { name: 'List options' }))
  expect(screen.getByRole('button', { name: 'Reset list' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-15' } })
  fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2026-12-14' } })
  expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Reset list' }))
  expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled()
  expect(screen.getByLabelText('From')).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Reset list' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await screen.findByText('No access events yet.')
})

test('locations and hikes with the same name have distinct accessible identities', async () => {
  jest.mocked(access.accessRequest).mockResolvedValue({
    items: [
      { hike_name: 'Shared' },
      { location_id: 'trail', location_name: 'Shared', location_kind: 'trail' },
      { location_id: 'area', location_name: 'Shared', location_kind: 'area' },
    ].map((item, index) => ({
      ...item,
      id: String(index),
      environment: 'local',
      occurred_at: '2026-12-15T10:00:00Z',
      credential_name: 'Delivery',
      operation: 'update_photo_text',
      outcome: 'successful',
    })),
    total: 3,
  })
  render(<TestLog credentials={[]} initial="" />)
  for (const name of [/Hike Shared/, /Trail Shared/, /Hiking area Shared/]) {
    expect(await screen.findByRole('button', { name })).toBeInTheDocument()
  }
})
