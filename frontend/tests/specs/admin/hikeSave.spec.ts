import { confirmAdmin } from '@/admin/confirm'
import { confirmHikeSave } from '@/app/admin/ui/HikeWorkspace/confirmHikeSave'

jest.mock('@/admin/confirm', () => ({ confirmAdmin: jest.fn() }))

const planned = {
  status: 'planned',
  track_collection_id: 'route-a',
  time_zone: 'Europe/Stockholm',
  tracking_start_at: '2026-06-08T12:00:00Z',
  tracking_end_at: '2026-06-15T12:00:00Z',
}
const changed = {
  ...planned,
  status: 'ongoing',
  track_collection_id: 'route-b',
  tracking_end_at: '2026-06-14T12:00:00Z',
}
const confirm = jest.mocked(confirmAdmin)

test('a hike can only start through an explicit save', async () => {
  await expect(confirmHikeSave(planned, changed, false)).resolves.toBeUndefined()
  expect(confirm).not.toHaveBeenCalled()
})

test('only accepted route and calendar changes enter the write', async () => {
  confirm.mockResolvedValue(true)
  await expect(confirmHikeSave(planned, changed, true)).resolves.toEqual({
    confirm_route_replacement: true,
    confirm_calendar_reset: true,
  })
  expect(confirm.mock.calls.map(([action]) => action)).toEqual([
    'startHike',
    'changeRouteTemplate',
    'resetCalendar',
  ])
})

test('declining any pending step cancels the whole save', async () => {
  confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  await expect(confirmHikeSave(planned, changed, true)).resolves.toBeUndefined()
  expect(confirm.mock.calls.map(([action]) => action)).toEqual(['startHike', 'changeRouteTemplate'])
})

test('extending the existing end does not reset the calendar', async () => {
  await expect(
    confirmHikeSave(planned, { ...planned, tracking_end_at: '2026-06-16T12:00:00Z' }, true),
  ).resolves.toEqual({})
  expect(confirm).not.toHaveBeenCalled()
})
