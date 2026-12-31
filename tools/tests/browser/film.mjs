import assert from 'node:assert/strict'

export async function filmPanel(page) {
  const panel = page.locator('[data-film]')
  const highlights = page.locator('[data-highlights]')
  await highlights.waitFor()
  if (!(await panel.count())) return highlights
  await panel.getByRole('heading', { level: 2 }).waitFor()
  await panel.evaluate(async (element) => {
    await document.fonts.ready
    element.scrollIntoView({ block: 'center', behavior: 'instant' })
  })
  await panel.locator('img').evaluate((poster) => poster.decode())

  return panel
}

export async function checkFilmControls(page, panel) {
  const id = await panel.getAttribute('data-film')
  if (!id) {
    assert.equal(await panel.locator('a').count(), 2)
    return
  }
  assert.match(id, /^[a-zA-Z0-9_-]{11}$/)
  const playerUrl = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1'
  const poster = panel.locator('button[aria-label][aria-haspopup="dialog"]')
  const label = await poster.getAttribute('aria-label')
  assert.ok(label && label.includes(await panel.getByRole('heading').innerText()))
  const icon = panel.locator('img + span:has(svg)')
  const bounds = await panel.boundingBox()
  const header = await page.locator('[data-site-header]').boundingBox()
  assert.ok(bounds.y >= (header?.y ?? 0) + (header?.height ?? 0), 'Film under the header')
  assert.ok(bounds.y + bounds.height <= page.viewportSize().height, 'Film extends below viewport')
  await assertInside(panel, [
    panel.getByRole('heading'),
    panel.locator('small'),
    ...(await panel.getByRole('link').all()),
    poster,
  ])
  await assertInside(poster, [icon])

  // Exercise the real dialog and iframe load without sending a request to the provider.
  const embeds = []
  await page.route('https://www.youtube-nocookie.com/embed/**', async (route) => {
    embeds.push(route.request().url())
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Local player boundary</title>',
    })
  })
  const box = await icon.boundingBox()
  const position = { x: box.x + box.width / 2 - bounds.x, y: box.y + box.height / 2 - bounds.y }
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await poster.tap({ position })
  } else {
    await poster.click({ position })
  }
  await checkDialog(page, poster, 'escape', playerUrl)
  await poster.press('Enter')
  await checkDialog(page, poster, 'close', playerUrl)
  assert.deepEqual(embeds, [playerUrl, playerUrl])
}

async function assertInside(container, children) {
  const outer = await container.boundingBox()
  for (const child of children) {
    const box = await child.boundingBox()
    assert.ok(box && box.width > 0 && box.height > 0, 'Missing film element')
    assert.ok(
      box.x >= outer.x - 1 && box.x + box.width <= outer.x + outer.width + 1,
      'Film clipped horizontally',
    )
    assert.ok(
      box.y >= outer.y - 1 && box.y + box.height <= outer.y + outer.height + 1,
      'Film clipped vertically',
    )
  }
}

async function checkDialog(page, trigger, close, playerUrl) {
  const dialog = page.getByRole('dialog')
  const player = dialog.locator('[aria-busy="false"] iframe')
  await player.waitFor({ state: 'visible' })
  assert.equal(await player.getAttribute('src'), playerUrl)
  assert.match(await player.getAttribute('allow'), /\bautoplay\b/)
  assert.equal(await player.evaluate((frame) => getComputedStyle(frame).opacity), '1')
  const mounted = await dialog.elementHandle()
  if (close === 'escape') {
    await page.keyboard.press('Escape')
  } else {
    await dialog.getByRole('button').click()
  }
  // A closed native dialog leaves the accessibility tree before React handles close.
  await page.waitForFunction((node) => !node.isConnected, mounted)
  await page.waitForFunction(
    (node) => document.activeElement === node,
    await trigger.elementHandle(),
  )
}
