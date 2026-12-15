import assert from 'node:assert/strict'

/** Run in the disposable browser fixture's signed-in human session. */
export async function checkEditorialAccess(page, origin) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Stockholm' })
  await page.goto(origin + '/admin/api-access')
  await page.getByRole('heading', { name: 'API access', exact: true }).waitFor()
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
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const response = await page.request.get(origin + '/api/admin/backend/admin/api-access/credentials')
  assert.equal(response.status(), 200)
  const credential = (await response.json()).find((row) => row.name === 'Browser fixture')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const summary = page.getByRole('button', { name: /Browser fixture/ })
    await summary.waitFor()
    assert.ok((await summary.innerText()).includes('View details'))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  }
  assert.equal(new Date(credential.expires_at).toISOString(), '2099-07-14T22:00:00.000Z')
  await page.getByRole('button', { name: /Browser fixture/ }).click()
  await page.getByRole('button', { name: 'Revoke credential' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke credential' }).click()
  await page.getByRole('button', { name: 'View activity' }).click()
  await page.getByRole('button', { name: /revoke credential/ }).click()
  await page.getByText('Request ID', { exact: true }).waitFor()
}
