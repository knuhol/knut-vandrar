import assert from 'node:assert/strict'

/** Run in the disposable browser fixture's signed-in human session. */
export async function checkEditorialAccess(page, origin) {
  await page.goto(origin + '/admin/api-access')
  await page.getByRole('heading', { name: 'API access', exact: true }).waitFor()
  const system = page.locator('[data-admin-sidebar] section[aria-label="System"] a')
  assert.deepEqual(
    (await system.evaluateAll((links) => links.map((link) => link.pathname))).slice(0, 2),
    ['/admin/garmin-inreach', '/admin/api-access'],
  )
  await page.getByRole('button', { name: 'Create credential' }).click()
  const dialog = page.getByRole('dialog')
  const read = dialog.getByRole('checkbox', { name: 'Read hikes' })
  const draft = dialog.getByRole('checkbox', { name: 'Write draft hikes' })
  const published = dialog.getByRole('checkbox', {
    name: 'Write published hikes',
  })
  await dialog.getByLabel('Credential name').fill('Browser fixture')
  assert.equal(await dialog.getByRole('button', { name: 'Create credential' }).isEnabled(), false)
  for (const first of [draft, published]) {
    const other = first === draft ? published : draft
    await first.check()
    assert.equal(await read.isChecked(), true)
    assert.equal(await read.isDisabled(), true)
    assert.equal(await other.isChecked(), false)
    await other.check()
    await first.uncheck()
    assert.equal(await read.isDisabled(), true)
    await other.uncheck()
    assert.equal(await read.isEnabled(), true)
    assert.equal(await read.isChecked(), true)
    await read.uncheck()
  }
  await dialog.getByLabel('Expiry date (optional)').fill('2099-07-14')
  await read.check()
  await dialog.getByRole('button', { name: 'Create credential' }).click()
  await page.getByRole('heading', { name: 'Save your credential' }).waitFor()
  assert.equal(await dialog.locator('code').count(), 1)
  assert.equal(await dialog.getByText(/deployment identifier/i).count(), 0)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(
      await dialog.evaluate((element) =>
        [...element.querySelectorAll('code, .MuiDialogContent-root')].every(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ),
    )
  }
  await dialog.getByRole('button', { name: 'Copy token' }).click()
  await dialog.getByText('Token copied.', { exact: true }).waitFor()
  assert.ok(
    await dialog
      .locator('code')
      .evaluate(async (node) => (await navigator.clipboard.readText()) === node.textContent),
  )
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  const response = await page.request.get(
    origin + '/api/admin/backend/admin/api-access/credentials',
  )
  assert.equal(response.status(), 200)
  const credential = (await response.json()).find((row) => row.name === 'Browser fixture')
  assert.ok(!('issuer' in credential))
  assert.equal(await page.getByText(/deployment identifier/i).count(), 0)
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const summary = page.getByRole('button', {
      name: /View details · Browser fixture/,
    })
    const card = summary.locator('xpath=ancestor::section[1]')
    assert.equal(
      await card.evaluate((node) => getComputedStyle(node).backgroundColor),
      'rgb(30, 30, 30)',
    )
    assert.equal(await summary.locator('span').first().isVisible(), width > 700)
    assert.equal(Math.round((await summary.boundingBox()).height), 44)
    assert.ok(await card.getByText('Active', { exact: true }).isVisible())
    await summary.click()
    const activity = await page.getByRole('button', { name: 'View activity' }).boundingBox()
    const revoke = await page.getByRole('button', { name: 'Revoke credential' }).boundingBox()
    assert.ok(
      revoke.x >= activity.x + activity.width + 7 || revoke.y >= activity.y + activity.height + 7,
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.getByRole('button', { name: /Hide details · Browser fixture/ }).click()
  }
  assert.equal(new Date(credential.expires_at).toISOString(), '2099-07-14T22:00:00.000Z')
  await page.getByRole('button', { name: /View details · Browser fixture/ }).click()
  await page.getByRole('button', { name: 'Revoke credential' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke credential' }).click()
  await page.getByRole('button', { name: 'View activity' }).click()
  await page.getByRole('button', { name: /Revoke credential/ }).click()
  await page.getByText('Request ID', { exact: true }).waitFor()
  await page.getByText('1–2 of 2 results').waitFor()
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }
  await page.getByRole('combobox', { name: 'Items per page' }).click()
  await page.getByRole('option', { name: '20', exact: true }).click()
  await page.getByText('1–2 of 2 results').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Previous', exact: true }).isDisabled())
  assert.ok(await page.getByRole('button', { name: 'Next', exact: true }).isDisabled())
  await page.getByRole('button', { name: 'Clear filters' }).click()
}
