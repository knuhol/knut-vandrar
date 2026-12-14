import assert from 'node:assert/strict'

const PLAYER = 'https://www.youtube-nocookie.com/embed/imJxg7T6Wn0?autoplay=1'

export async function filmPanel(page) {
  const panel = page.locator('[data-placement="feature"][data-mobile-media]')
  await panel.getByRole('heading', { level: 2 }).waitFor()
  await panel.evaluate(async (element) => {
    await document.fonts.ready
    element.scrollIntoView({ block: 'center', behavior: 'instant' })
  })
  await panel.locator('img').evaluate((poster) => poster.decode())

  return panel
}

export async function checkFilmControls(page, panel) {
  const poster = panel.locator('button[aria-label][aria-haspopup="dialog"]')
  const play = panel.locator('button[aria-haspopup="dialog"]:not([aria-label])')
  const label = await poster.getAttribute('aria-label')
  assert.ok(label && label === (await play.innerText()).trim())
  const icon = poster.locator('span:has(svg)')
  const bounds = await panel.boundingBox()
  const header = await page.locator('[data-site-header]').boundingBox()
  assert.ok(bounds.y >= (header?.y ?? 0) + (header?.height ?? 0), 'Film under the header')
  assert.ok(bounds.y + bounds.height <= page.viewportSize().height, 'Film extends below viewport')
  await assertInside(panel, [
    panel.getByRole('heading'),
    panel.locator('p').first(),
    panel.locator('p').last(),
    play,
    panel.getByRole('link'),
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
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await icon.tap()
  } else {
    await icon.click()
  }
  await checkDialog(page, poster, 'escape')
  await play.press('Enter')
  await checkDialog(page, play, 'close')
  assert.deepEqual(embeds, [PLAYER, PLAYER])

  return { label, bounds, icon: await icon.boundingBox(), embeds: embeds.length }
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

async function checkDialog(page, trigger, close) {
  const dialog = page.getByRole('dialog')
  const player = dialog.locator('[aria-busy="false"] iframe')
  await player.waitFor({ state: 'visible' })
  assert.equal(await player.getAttribute('src'), PLAYER)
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
