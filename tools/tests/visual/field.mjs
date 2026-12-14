import assert from 'node:assert/strict'

// Both presentations use the real production Field route and one read-only synthetic response.
export async function checkFieldGroups(context, origin) {
  const page = await context.newPage()
  const night = {
    id: 'c0000000-0000-4000-8000-000000000001',
    revision: 'fixture-night',
    number: 1,
    date: '2026-06-07',
    arrival_at: '2026-06-07T21:00:00Z',
    departure_at: null,
    confirmed: true,
    ongoing: true,
    attention: true,
    accommodation_type: 'tent',
    has_detection_location: false,
  }
  let reviewing = true
  const groups = {}
  try {
    await page.route('**/api/admin/backend/admin/field', async (route) => {
      assert.equal(route.request().method(), 'GET')
      const response = await route.fetch()
      assert.equal(response.status(), 200)
      const field = await response.json()
      const [planned] = field.planned
      assert.ok(planned, 'the Field fixture needs a planned hike')
      await route.fulfill({
        response,
        json: {
          ...field,
          planned: [],
          ongoing: {
            ...planned,
            recorded_nights: 1,
            attention: reviewing ? [night] : [],
            last_night: night,
            has_active_night: true,
            tracking: { polling_health: 'idle', interval_minutes: 10 },
            stages: {
              completed: 1,
              total: 2,
              recorded_km: 12,
              planned_km: 20,
              current: reviewing ? { ordinal: 2, label: 'Juniper ridge' } : null,
            },
            hiking_progress: { completed: 12000, remaining: 8000, average_metres_per_day: 30000 },
          },
        },
      })
    })
    for (const phase of ['review', 'reviewed']) {
      reviewing = phase === 'review'
      await page.goto(origin + '/admin/field', { waitUntil: 'domcontentloaded' })
      const statistics = page.getByText('Average progress', { exact: true })
      const date = page.getByText(/7 Jun 2026/)
      await statistics.waitFor()
      await date.waitFor()
      const readGroup = (node) => {
        const { paddingTop, borderTopWidth } = getComputedStyle(node)
        return { padding: paddingTop, border: borderTopWidth }
      }
      const timing = date.locator('xpath=../..')
      const metrics = statistics.locator('xpath=ancestor::dl/..')
      groups[phase] = {
        timing: await timing.evaluate(readGroup),
        metrics: await metrics.evaluate(readGroup),
      }
      const expected = { padding: '12px', border: reviewing ? '1px' : '0px' }
      assert.deepEqual(groups[phase].timing, expected, phase + ' overnight timing')
      assert.deepEqual(groups[phase].metrics, expected, phase + ' expedition statistics')
      if (!reviewing) {
        const accommodation = timing.locator('xpath=following-sibling::*[1]')
        groups[phase].accommodation = await accommodation.evaluate(readGroup)
        assert.deepEqual(groups[phase].accommodation, expected, 'reviewed accommodation')
      }
    }
    return groups
  } finally {
    await page.close()
  }
}
