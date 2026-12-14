import assert from 'node:assert/strict'
import path from 'node:path'

export async function browseHikes(context, origin) {
  const page = await context.newPage()
  try {
    await page.goto(origin + '/en/hikes')
    await page.locator('a[href="/en/hikes/juniper"]').first().click()
    await page.waitForURL(origin + '/en/hikes/juniper')
    await page.getByRole('heading', { level: 1, name: 'Juniper ridge' }).waitFor()
    const photo = page.getByRole('button', { name: /^Open photo 1:/ })
    await photo.press('Enter')
    const viewer = page.getByRole('dialog')
    await viewer.getByRole('button', { name: 'Close photo viewer' }).waitFor()
    await page.keyboard.press('Escape')
    await viewer.waitFor({ state: 'hidden' })
    assert.ok(await photo.evaluate((node) => node === document.activeElement), 'Gallery lost focus')

    await page.goBack()
    await page.waitForURL(origin + '/en/hikes')
    await page.locator('a[href="/en/hikes/juniper"]').first().waitFor()
    await page.goForward()
    await page.getByRole('heading', { level: 1, name: 'Juniper ridge' }).waitFor()

    for (const [locale, directory, title] of [
      ['sv', 'vandringar', 'Enåsen'],
      ['cs', 'hiky', 'Jalovcový hřeben'],
    ]) {
      await page.goto(origin + '/' + locale + '/' + directory)
      await page
        .locator('a[href="/' + locale + '/' + directory + '/juniper"]')
        .first()
        .click()
      await page.getByRole('heading', { level: 1, name: title }).waitFor()
      assert.equal(await page.locator('html').getAttribute('lang'), locale)
    }
  } finally {
    await page.close()
  }
}

async function checkUploads(request, proxy, headers, draftId, image) {
  const gallery = proxy + '/hikes/' + draftId + '/photos'
  const proposed = Buffer.alloc(6_000_000)
  image.copy(proposed)
  const binaryHeaders = { ...headers, 'Content-Type': 'application/octet-stream' }
  const uploaded = await request.post(gallery, { headers: binaryHeaders, data: proposed })
  assert.equal(uploaded.status(), 201, 'The gallery proxy must accept photos above 5 MB')
  const oversized = await request.post(gallery, {
    headers: binaryHeaders,
    data: Buffer.alloc(25_000_001),
  })
  assert.equal(oversized.status(), 413, 'The gallery proxy must enforce its 25 MB limit')
}

export async function editAsAdmin(context, origin, password, draftId, output, image) {
  const page = await context.newPage()
  const auth = origin + '/api/admin/auth'
  const proxy = origin + '/api/admin/backend'
  const listing = proxy + '/admin-listings/hikes'
  const headers = { Origin: origin }
  try {
    assert.equal((await context.request.get(listing)).status(), 401)
    const crossOrigin = { Origin: 'https://other.invalid' }
    assert.equal(
      (
        await context.request.post(auth, {
          headers: crossOrigin,
          data: { password },
        })
      ).status(),
      403,
    )
    assert.equal(
      (await context.request.post(auth, { headers, data: { password: 'bad-password' } })).status(),
      401,
    )

    await page.goto(origin + '/admin/hikes')
    const passwordInput = page.locator('input[name="password"]')
    await passwordInput.fill(password)
    await page.getByRole('button', { name: 'Show password' }).click()
    assert.equal(await passwordInput.getAttribute('type'), 'text')
    await page.getByRole('button', { name: 'Hide password' }).click()
    assert.equal(await passwordInput.getAttribute('type'), 'password')
    const [login] = await Promise.all([
      page.waitForResponse(
        (response) => response.url() === auth && response.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Log in' }).click(),
    ])
    assert.equal(login.status(), 200)
    const cookie = (await context.cookies()).find(({ name }) => name === 'admin_session')
    assert.ok(cookie?.httpOnly, 'The admin session must be HTTP-only')
    assert.equal(cookie.sameSite, 'Strict')

    const draft = '/admin/hikes/' + draftId
    const write = proxy + '/hikes/' + draftId
    assert.equal(
      (await context.request.patch(write, { headers: crossOrigin, data: {} })).status(),
      403,
    )
    await page
      .locator('a[href="' + draft + '"]')
      .first()
      .click()
    await page.waitForURL(origin + draft)
    const section = page.getByRole('button', { name: 'General', exact: true })
    const title = page.getByRole('textbox', { name: 'Title · English' })
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
    const newTitle = 'Revised ridge notes'
    const [save] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/admin/backend/hikes/' + draftId &&
          response.request().method() === 'PATCH',
      ),
      title.fill(newTitle),
    ])
    assert.ok(save.ok(), 'Draft autosave failed through the production proxy: ' + save.status())
    await page.getByRole('heading', { name: newTitle, exact: true }).first().waitFor()
    await page.reload()
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
    assert.equal(await title.inputValue(), newTitle, 'The draft edit did not survive reload')

    await checkUploads(context.request, proxy, headers, draftId, image)
    assert.equal((await context.request.delete(auth, { headers: crossOrigin })).status(), 403)
    assert.equal((await context.request.get(listing)).status(), 200)
    assert.equal((await context.request.delete(auth, { headers })).status(), 200)
    assert.equal((await context.request.get(listing)).status(), 401)
    let rejected
    for (let attempt = 0; attempt < 8; attempt++) {
      rejected = await context.request.post(auth, { headers, data: { password: 'bad-password' } })
      if (rejected.status() === 429) break
      assert.equal(rejected.status(), 401)
    }
    assert.equal(rejected.status(), 429, 'Repeated failed sign-ins must be rate limited')
    assert.equal(rejected.headers()['retry-after'], '900')
  } catch (error) {
    await page
      .screenshot({
        path: path.join(output, 'failed-admin-journey.png'),
        timeout: 5000,
      })
      .catch(() => {})
    throw error
  } finally {
    await page.close()
  }
}
