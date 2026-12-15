import { fireEvent, render, screen } from '@testing-library/react'

import { AccessLog } from '@/app/admin/ui/ApiAccess/AccessLog'
import * as access from '@/app/admin/ui/ApiAccess/access'

jest.mock('@/app/admin/ui/ApiAccess/access', () => ({
  ...jest.requireActual<typeof access>('@/app/admin/ui/ApiAccess/access'),
  accessRequest: jest.fn(),
}))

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
  render(<AccessLog credentials={[]} initial="" />)
  fireEvent.click(await screen.findByRole('button', { name: /Example hike/ }))
  expect(screen.getByText('Operation key')).toBeInTheDocument()
  expect(screen.getByText(operationKey)).toBeInTheDocument()
  expect(screen.getByText('server-request')).toBeInTheDocument()
})
