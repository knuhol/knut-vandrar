/* global window, document, getComputedStyle */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const { origin } = new URL(process.argv[2])
const ignoreHTTPSErrors = process.env.TEST_IGNORE_HTTPS_ERRORS === '1'
const browser = await chromium.launch()
const publicPath = '/en'
const adminPath = '/admin/hikes'

async function appearance(page, path) {
  await page.waitForURL(new URL(path, origin).href)
  await page.locator(path === adminPath ? 'input[type=password]' : 'main h1').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => Boolean(window.next?.router))
  const iconSelector =
    path === adminPath ? '[aria-label="Show password"] svg' : 'main svg.tabler-icon'
  await page.locator(iconSelector).first().waitFor()
  return page.evaluate((selector) => {
    const body = getComputedStyle(document.body)
    const icon = document.querySelector(selector)
    const css = [...document.styleSheets]
      .filter((sheet) => !sheet.href || new URL(sheet.href).origin === window.location.origin)
      .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
      .join('\n')
    return {
      font: body.fontFamily,
      iconScale: getComputedStyle(icon).scale,
      size: body.fontSize,
      background: body.backgroundColor,
      scrollPadding: getComputedStyle(document.documentElement).scrollPaddingTop,
      publicStyles: css.includes('--color-forest:'),
      adminStyles: css.includes('--admin-focus-color:'),
    }
  }, iconSelector)
}

async function push(page, path) {
  // Exercise the hydrated App Router without adding cross-workspace links to the product.
  await page.evaluate((destination) => window.next.router.push(destination), path)
  return appearance(page, path)
}

async function mobileLogin() {
  const page = await browser.newPage({
    viewport: { width: 390, height: 700 },
    hasTouch: true,
    ignoreHTTPSErrors,
  })
  try {
    await page.goto(new URL(adminPath, origin).href)
    await appearance(page, adminPath)
    const panel = await page.locator('form').boundingBox()
    const badge = await page
      .getByRole('complementary', { name: 'Deployment environment' })
      .boundingBox()
    assert.equal(badge.x, panel.x)
    assert.equal(badge.width, panel.width)
    assert.equal(badge.y + badge.height, panel.y)
    const password = page.locator('input[name=password]')
    await password.fill('fixture')
    await page.getByRole('button', { name: 'Show password' }).click()
    assert.equal(await password.getAttribute('type'), 'text')
    assert.equal(await password.inputValue(), 'fixture')
    await page.getByRole('button', { name: 'Hide password' }).click()
    assert.equal(await password.getAttribute('type'), 'password')
    assert.equal(await page.getByRole('link', { name: 'Public website' }).getAttribute('href'), '/')
  } finally {
    await page.close()
  }
}

try {
  const page = await browser.newPage({
    ignoreHTTPSErrors,
  })
  await page.goto(new URL(publicPath, origin).href)
  const publicAppearance = await appearance(page, publicPath)
  assert.equal(publicAppearance.publicStyles, true)
  assert.equal(publicAppearance.adminStyles, false)
  assert.equal(publicAppearance.iconScale, 'none')

  await page.goto(new URL(adminPath, origin).href)
  const adminAppearance = await appearance(page, adminPath)
  const bar = await page
    .getByRole('complementary', { name: 'Deployment environment' })
    .boundingBox()
  const form = await page.locator('form').boundingBox()
  assert.equal(bar.x, form.x)
  assert.equal(bar.width, form.width)
  assert.equal(bar.y + bar.height, form.y)
  assert.ok(Math.abs(bar.x + bar.width / 2 - page.viewportSize().width / 2) <= 1)
  assert.equal(adminAppearance.adminStyles, true)
  assert.equal(adminAppearance.publicStyles, false)
  assert.equal(adminAppearance.iconScale, '1.08')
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
  const outlineAppearance = () =>
    inputRoot.locator('fieldset').evaluate((node) => {
      const style = getComputedStyle(node)
      return {
        left: style.borderLeftColor,
        top: style.borderTopColor,
        width: style.borderLeftWidth,
        radius: style.borderTopLeftRadius,
      }
    })
  async function checkField() {
    const control = await inputRoot.boundingBox()
    const caption = await label.boundingBox()
    assert.equal(control.height, 40)
    assert.equal(caption.x, control.x)
    assert.ok(caption.y + caption.height <= control.y)
    assert.equal(await label.evaluate((node) => getComputedStyle(node).transform), 'none')
  }
  await checkField()
  const focusedOutline = await outlineAppearance()
  assert.equal(focusedOutline.left, focusedOutline.top)
  assert.equal(focusedOutline.width, '2px')
  await password.press('Tab')
  await checkField()
  assert.match(await focusRing(), /1px solid/)
  const restingOutline = await outlineAppearance()
  assert.equal(restingOutline.width, '2px')
  assert.notEqual(restingOutline.radius, '0px')
  assert.notEqual(restingOutline.left, restingOutline.top)
  assert.equal(restingOutline.left, focusedOutline.left)
  assert.equal(await label.innerText(), 'Password')
  assert.equal(await label.evaluate((node) => getComputedStyle(node).fontWeight), '500')
  await inputRoot.hover()
  const hoveredOutline = await outlineAppearance()
  assert.equal(hoveredOutline.left, hoveredOutline.top)
  assert.equal(hoveredOutline.width, restingOutline.width)
  assert.equal(hoveredOutline.radius, restingOutline.radius)
  await page.mouse.move(0, 0)
  assert.deepEqual(await outlineAppearance(), restingOutline)
  assert.equal(
    await page
      .getByRole('button', { name: 'Show password' })
      .evaluate((node) => getComputedStyle(node).outline),
    ring,
  )
  await password.fill('fixture')
  await password.press('Tab')
  await checkField()
  const populatedOutline = await outlineAppearance()
  assert.notEqual(populatedOutline.left, restingOutline.left)
  assert.equal(populatedOutline.width, restingOutline.width)
  assert.equal(populatedOutline.radius, restingOutline.radius)
  assert.equal(populatedOutline.top, restingOutline.top)
  await password.clear()
  await password.press('Tab')
  assert.deepEqual(await outlineAppearance(), restingOutline)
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
  await mobileLogin()
  process.stdout.write(
    'Passed admin stylesheet, semantic colour, focus, router, history and responsive sign-in checks.\n',
  )
} finally {
  await browser.close()
}
