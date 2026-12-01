/* global window, document, getComputedStyle */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const { origin, hostname } = new URL(process.argv[2])
const browser = await chromium.launch()
const publicPath = '/en'
const adminPath = '/admin/hikes'

async function appearance(page, path) {
  await page.waitForURL(new URL(path, origin).href)
  await page.locator(path === adminPath ? 'input[type=password]' : 'main h1').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => Boolean(window.next?.router))
  return page.evaluate(() => {
    const body = getComputedStyle(document.body)
    const css = [...document.styleSheets]
      .filter((sheet) => !sheet.href || new URL(sheet.href).origin === window.location.origin)
      .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
      .join('\n')
    return {
      font: body.fontFamily,
      size: body.fontSize,
      background: body.backgroundColor,
      scrollPadding: getComputedStyle(document.documentElement).scrollPaddingTop,
      publicStyles: css.includes('--color-forest:'),
      adminStyles: css.includes('--admin-focus-color:'),
    }
  })
}

async function push(page, path) {
  // Exercise the hydrated App Router without adding cross-workspace links to the product.
  await page.evaluate((destination) => window.next.router.push(destination), path)
  return appearance(page, path)
}

async function mobileIndicator() {
  const page = await browser.newPage({
    viewport: { width: 390, height: 700 },
    hasTouch: true,
    ignoreHTTPSErrors: ['localhost', '127.0.0.1', '[::1]'].includes(hostname),
  })
  try {
    await page.goto(new URL(adminPath, origin).href)
    await appearance(page, adminPath)
    const marker = page.locator('aside[aria-label="Deployment environment"]')
    await marker.waitFor()
    const rectangle = () =>
      marker.evaluate((element) => {
        const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
        return { left, top, right, bottom, width, height }
      })
    const start = await rectangle()
    assert.equal(start.width, start.height)
    assert.ok(start.left > 300 && start.top < start.height)

    const touch = await page.context().newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.left + start.width / 2, y: start.top + start.height / 2 }],
    })
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 1, y: 699 }],
    })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const dragged = await rectangle()
    assert.ok(dragged.left >= 0 && dragged.left < start.width)
    assert.ok(dragged.bottom <= 700 && dragged.bottom > 650)

    await page.reload()
    await marker.waitFor()
    await page.waitForFunction(() => Boolean(window.next?.router))
    assert.deepEqual(await rectangle(), dragged)
    await page.setViewportSize({ width: 740, height: 360 })
    await page.waitForFunction(
      () => document.querySelector('aside').getBoundingClientRect().bottom <= 360,
    )
    const rotated = await rectangle()
    assert.equal(rotated.left, dragged.left)
    assert.equal(360 - rotated.bottom, 700 - dragged.bottom)
  } finally {
    await page.close()
  }
}

try {
  const page = await browser.newPage({
    ignoreHTTPSErrors: ['localhost', '127.0.0.1', '[::1]'].includes(hostname),
  })
  await page.goto(new URL(publicPath, origin).href)
  const publicAppearance = await appearance(page, publicPath)
  assert.equal(publicAppearance.publicStyles, true)
  assert.equal(publicAppearance.adminStyles, false)

  await page.goto(new URL(adminPath, origin).href)
  const adminAppearance = await appearance(page, adminPath)
  const bar = await page
    .getByRole('complementary', { name: 'Deployment environment' })
    .boundingBox()
  assert.equal(bar.x, 0)
  assert.equal(bar.width, page.viewportSize().width)
  assert.equal(adminAppearance.adminStyles, true)
  assert.equal(adminAppearance.publicStyles, false)
  assert.equal(adminAppearance.scrollPadding, 'auto')
  assert.match(adminAppearance.font, /Roboto/)

  const password = page.locator('input[type=password]')
  await page.keyboard.press('Tab')
  await password.focus()
  const inputRoot = page.locator('.MuiInputBase-root').first()
  const focusRing = () =>
    inputRoot.locator('fieldset').evaluate((node) => getComputedStyle(node).borderTop)
  assert.equal(await inputRoot.evaluate((node) => getComputedStyle(node).outlineStyle), 'none')
  const ring = await focusRing()
  assert.match(ring, /2px solid/)

  const label = page.locator('label').filter({ hasText: 'Password' })
  assert.equal(await label.getAttribute('data-shrink'), 'true')
  await password.press('Tab')
  assert.equal(await label.getAttribute('data-shrink'), 'false')
  assert.match(await focusRing(), /1px solid/)
  await password.fill('fixture')
  await password.press('Tab')
  assert.equal(await label.getAttribute('data-shrink'), 'true')
  await password.focus()
  assert.equal(await focusRing(), ring)

  const lifecycleBefore = await inputRoot.evaluate((node) =>
    getComputedStyle(node).getPropertyValue('--mui-admin-lifecycle-planned').trim(),
  )
  assert.equal(lifecycleBefore.toLowerCase(), '#64b5f6')
  await inputRoot.evaluate((node) => {
    node.style.setProperty('--color-orange', 'magenta')
    node.style.setProperty('--mui-admin-entity-hike', 'lime')
  })
  assert.equal(await focusRing(), ring)
  assert.equal(
    await inputRoot.evaluate((node) =>
      getComputedStyle(node).getPropertyValue('--mui-admin-lifecycle-planned').trim(),
    ),
    lifecycleBefore,
  )
  await page.keyboard.press('Tab')
  assert.equal(
    await page.locator('button[type=submit]').evaluate((node) => getComputedStyle(node).outline),
    ring,
  )

  assert.deepEqual(await push(page, publicPath), publicAppearance)
  assert.deepEqual(await push(page, adminPath), adminAppearance)
  assert.deepEqual(await push(page, publicPath), publicAppearance)
  await page.goBack()
  assert.deepEqual(await appearance(page, adminPath), adminAppearance)
  await page.goForward()
  assert.deepEqual(await appearance(page, publicPath), publicAppearance)
  await mobileIndicator()
  process.stdout.write(
    'Passed admin stylesheet, semantic colour, focus, router, history and mobile environment indicator checks.\n',
  )
} finally {
  await browser.close()
}
