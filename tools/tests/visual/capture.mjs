/** Render public and authenticated states from one isolated production build. */
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

import { checkFieldGroups } from './field.mjs'
import { checkFilmControls, filmPanel } from './film.mjs'
import { checkImages } from './images.mjs'
import { browseHikes, publishAsAdmin } from './journeys.mjs'
import { checkStreaming } from './streaming.mjs'
import { measureNavigation } from './timing.mjs'

const [workspace, output, serializedWidths, matrix, role] = process.argv.slice(2)
const api = new URL(process.env.INTERNAL_API_URL).origin
const SNAPSHOT_TIME = '2026-06-08T12:00:00Z'
const server = fork(new URL('./server.mjs', import.meta.url), [workspace, SNAPSHOT_TIME], {
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
})
const [credentials] = await Promise.race([
  once(server, 'message'),
  once(server, 'exit').then(([code]) => {
    throw new Error('Production fixture server exited during startup: ' + code)
  }),
])
const { origin, password } = credentials
const slugs = { en: 'hikes', sv: 'vandringar', cs: 'hiky' }
const titles = { en: 'Juniper ridge', sv: 'Enåsen', cs: 'Jalovcový hřeben' }
const LOCATION_ID = 'b0000000-0000-4000-8000-000000000001'
const states = {}
const films = {}
const landscape = Buffer.from(await (await fetch(api + '/visual-landscape.png')).arrayBuffer())
// Tile requests are fulfilled by the runner. No real tile, glyph or terrain service is contacted.
const tile = Buffer.from(await (await fetch(api + '/visual-tile.png')).arrayBuffer())
const dem = Buffer.from(await (await fetch(api + '/visual-dem.png')).arrayBuffer())
const tileHeaders = { 'Access-Control-Allow-Origin': '*' }
let browser
let fieldGroups
let editorSession

async function ready(page, target, admin) {
  await target.waitFor({ state: 'visible' })
  await target.scrollIntoViewIfNeeded()
  await page.evaluate(async () => {
    await document.fonts.ready
    const visible = [...document.images].filter((image) => {
      const box = image.getBoundingClientRect()
      return box.bottom > 0 && box.top < innerHeight && box.width && box.height && image.currentSrc
    })
    await Promise.all(visible.map((image) => image.decode()))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  if (!admin && (await page.locator('[data-section-navigation]').count())) {
    // Scrolling into a collection row changes the sticky header's actual reading/navigation mode.
    await page.waitForFunction(() => {
      const header = document.querySelector('[data-site-header]')
      const sentinel = document.querySelector('[data-section-navigation]')
      const submenu = document.getElementById('header-submenu')
      const reading = sentinel.getBoundingClientRect().top <= header.offsetHeight + 1
      return submenu && submenu.inert !== reading && (!reading || submenu.querySelector('button'))
    })
  }
  const info = await page.evaluate(() => {
    const css = [...document.styleSheets]
      .filter((sheet) => !sheet.href || new URL(sheet.href).origin === window.location.origin)
      .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
      .join('\n')
    return {
      public: css.includes('--color-forest:'),
      admin: css.includes('--admin-focus-color:'),
      width: document.documentElement.clientWidth,
      extent: document.documentElement.scrollWidth,
    }
  })
  assert.equal(info.admin, admin, 'Unexpected admin stylesheet visibility')
  assert.equal(info.public, !admin, 'Unexpected public stylesheet visibility')
  assert.ok(info.extent <= info.width + 1, 'Content clips horizontally: ' + JSON.stringify(info))
  const box = await target.boundingBox()
  assert.ok(
    box && box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= info.width + 1,
    'Target is clipped',
  )
  return box
}

async function capture(
  context,
  key,
  pathname,
  select,
  admin,
  { enlarged = false, afterCapture } = {},
) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.clock.setFixedTime(new Date(SNAPSHOT_TIME))
    if (key.includes('read-error')) {
      await page.route('**/api/admin/backend/admin-listings/hikes**', (route) =>
        route.fulfill({
          status: 503,
          json: { detail: 'Fixture read unavailable' },
        }),
      )
    }
    const response = await page.goto(origin + pathname, {
      waitUntil: 'domcontentloaded',
    })
    assert.equal(response?.status(), 200, pathname)
    await page.waitForFunction(() => Boolean(window.next?.router))
    if (enlarged)
      await page.addStyleTag({
        content: 'html { font-size: 200% !important; }',
      })
    const target = await select(page)
    const box = await ready(page, target, admin)
    const { width, height } = page.viewportSize()
    const frame = [
      Math.max(0, Math.floor(box.x)),
      Math.max(0, Math.floor(box.y)),
      Math.min(width, Math.ceil(box.x + box.width)),
      Math.min(height, Math.ceil(box.y + box.height)),
    ]
    assert.ok(frame[2] > frame[0] && frame[3] > frame[1], 'Target is outside the viewport')
    assert.deepEqual(errors, [], key + ' browser errors')
    await page.screenshot({
      path: path.join(output, key + '.png'),
      animations: 'disabled',
      caret: 'hide',
    })
    if (afterCapture) {
      await afterCapture(page, target)
      assert.deepEqual(errors, [], key + ' interaction errors')
    }
    states[key] = { size: [width, height], target: frame }
    console.log('Captured', key)
  } catch (error) {
    await page
      .screenshot({
        path: path.join(output, 'failed-' + key + '.png'),
        timeout: 5000,
      })
      .catch(() => {})
    throw new Error(key + ': ' + error.message, { cause: error })
  } finally {
    await page.close()
  }
}

async function signIn(context) {
  const response = await context.request.post(origin + '/api/admin/auth', {
    headers: { Origin: origin },
    data: { password },
  })
  assert.equal(response.status(), 200, 'Synthetic admin sign-in failed')
}

async function contextFor(width, authenticated, locale, forcedColors = 'none') {
  const context = await browser.newContext({
    ...(authenticated && editorSession ? { storageState: editorSession } : {}),
    viewport: { width, height: width <= 700 ? 844 : 900 },
    deviceScaleFactor: 1,
    locale,
    timezoneId: 'UTC',
    ignoreHTTPSErrors: true,
    hasTouch: width <= 700,
    reducedMotion: 'reduce',
    colorScheme: authenticated ? 'dark' : 'light',
    forcedColors,
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(15000)
  context.setDefaultNavigationTimeout(30000)
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (
      url.origin === origin &&
      ['/brand/featured-film.png', '/brand/hero-collage.webp'].includes(url.pathname)
    ) {
      return route.fulfill({ contentType: 'image/png', body: landscape })
    }
    if (url.hostname === 'tiles.openfreemap.org') {
      if (url.pathname === '/planet')
        return route.fulfill({
          headers: tileHeaders,
          json: {
            tilejson: '3.0.0',
            tiles: [api + '/visual-vector/{z}/{x}/{y}.pbf'],
            minzoom: 0,
            maxzoom: 14,
            vector_layers: [],
          },
        })
      if (url.pathname.endsWith('.json')) return route.fulfill({ headers: tileHeaders, json: {} })
      if (url.pathname.endsWith('.png'))
        return route.fulfill({
          headers: tileHeaders,
          contentType: 'image/png',
          body: tile,
        })
      if (url.pathname.endsWith('.pbf'))
        return route.fulfill({
          headers: tileHeaders,
          contentType: 'application/x-protobuf',
          body: Buffer.alloc(0),
        })
    }
    if (url.hostname === 'tiles.mapterhorn.com')
      return route.fulfill({
        headers: tileHeaders,
        contentType: 'image/png',
        body: dem,
      })
    if (url.origin === api && url.pathname.startsWith('/visual-vector/')) {
      return route.fulfill({
        headers: tileHeaders,
        contentType: 'application/x-protobuf',
        body: Buffer.alloc(0),
      })
    }
    if ([origin, api].includes(url.origin) || ['blob:', 'data:'].includes(url.protocol))
      return route.continue()
    return route.abort('blockedbyclient')
  })
  if (authenticated && !editorSession) {
    await signIn(context)
    editorSession = await context.storageState()
  }
  return context
}

async function publicStates(width, locale, enlarged = false) {
  const context = await contextFor(width, false, locale)
  const collection = '/' + locale + '/' + slugs[locale]
  const prefix = 'public-' + locale + '-' + width + '-'
  try {
    if (!enlarged && (matrix === 'full' || (locale === 'en' && width === 1440))) {
      await capture(
        context,
        prefix + 'home',
        '/' + locale,
        (page) => page.getByRole('heading', { level: 1 }),
        false,
      )
      // Keep the original home fixture. Load the project's own poster for the scrolled view.
      await context.route(origin + '/brand/featured-film.png', (route) => route.continue())
      const film = prefix + 'film'
      await capture(context, film, '/' + locale, filmPanel, false, {
        afterCapture: async (page, panel) => {
          films[film] = await checkFilmControls(page, panel)
        },
      })
    }
    if (!enlarged) {
      await capture(
        context,
        prefix + 'collection',
        collection,
        (page) => page.getByRole('heading', { name: titles[locale], exact: true }).first(),
        false,
      )
    }
    if (matrix === 'full' && !enlarged) {
      const about = { en: 'about', sv: 'om-mig', cs: 'o-mne' }
      const privacy = {
        en: 'privacy-policy',
        sv: 'integritetspolicy',
        cs: 'ochrana-soukromi',
      }
      for (const [name, slug] of [
        ['about', about[locale]],
        ['published-page', privacy[locale]],
      ]) {
        await capture(
          context,
          prefix + name,
          '/' + locale + '/' + slug,
          (page) => page.getByRole('heading', { level: 1 }),
          false,
        )
      }
      if (locale === 'en') {
        await capture(
          context,
          prefix + 'preview',
          '/preview',
          (page) => page.locator('#preview-title'),
          false,
        )
      }
      if (locale === 'en' && [390, 1440].includes(width)) {
        await capture(
          context,
          prefix + 'language-menu',
          '/en',
          async (page) => {
            const trigger = page.getByRole('button', {
              name: 'Language',
              exact: true,
            })
            if (width === 390) await trigger.tap()
            else {
              await trigger.focus()
              await page.keyboard.press('Enter')
              await page.keyboard.press('ArrowDown')
            }
            return page.getByRole('menu')
          },
          false,
        )
      }
    }
    if (!enlarged && locale === 'en' && width === 1440) {
      await capture(
        context,
        prefix + 'story',
        collection + '/juniper',
        async (page) => {
          const story = page.locator('article#story')
          await story.getByText('Across an open ridge.', { exact: true }).first().waitFor()
          // Scroll only once the independently streamed gallery below the story has its layout.
          await page.locator('#photos button[aria-haspopup="dialog"]').first().waitFor()
          await page.evaluate(() => document.fonts.ready)
          // Both the reference and the migrated story render a decorative patterned SVG.
          const trail = story.locator('..').locator('svg:has(pattern)')
          assert.equal(await trail.count(), 1, 'Expected one footstep trail')
          assert.equal(await trail.isVisible(), width === 1440, 'Unexpected footstep visibility')
          return story
        },
        false,
      )
    }
    await capture(
      context,
      prefix + (enlarged ? 'text-200-' : '') + 'detail',
      collection + '/juniper',
      (page) =>
        page.getByRole('heading', {
          level: 1,
          name: titles[locale],
          exact: true,
        }),
      false,
      { enlarged },
    )
  } finally {
    await context.close()
  }
}

async function adminStates(width, enlarged = false) {
  const context = await contextFor(width, true, 'en', enlarged ? 'active' : 'none')
  const prefix = 'admin-' + width + '-'
  try {
    if (!enlarged && matrix === 'full') {
      await capture(
        context,
        prefix + 'list',
        '/admin/locations',
        (page) => page.getByRole('link', { name: titles.en, exact: true }).first(),
        true,
      )
    }
    if (!enlarged && (matrix === 'full' || width > 700)) {
      await capture(
        context,
        prefix + 'editor',
        '/admin/locations/' + LOCATION_ID,
        async (page) => {
          const section = page.getByRole('button', {
            name: 'Location information',
            exact: true,
          })
          if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
          return page.getByRole('textbox', { name: 'Official website' })
        },
        true,
      )
    }
    if (!enlarged && (matrix === 'full' || width <= 700)) {
      await capture(
        context,
        prefix + 'portal',
        '/admin/locations',
        async (page) => {
          await page.getByRole('button', { name: 'Location list options' }).click()
          return page.getByRole('dialog')
        },
        true,
      )
      await capture(
        context,
        prefix + 'read-error',
        '/admin/hikes',
        async (page) => {
          const retry = page.getByRole('button', {
            name: 'Retry',
            exact: true,
          })
          await retry.waitFor()
          for (let count = 0; count < 80; count++) {
            await page.keyboard.press('Tab')
            if (await retry.evaluate((node) => node === document.activeElement)) break
          }
          assert.ok(
            await retry.evaluate((node) => {
              const style = getComputedStyle(node)
              const outline =
                style.outlineStyle !== 'none' &&
                parseFloat(style.outlineWidth) > 0 &&
                style.outlineColor !== 'transparent' &&
                style.outlineColor !== 'rgba(0, 0, 0, 0)'
              return (
                node === document.activeElement &&
                node.matches(':focus-visible') &&
                (outline || style.boxShadow !== 'none')
              )
            }),
            'Retry must receive sequential keyboard focus and show a visible indicator',
          )
          return retry
        },
        true,
      )
    }
    if (matrix === 'full' || width <= 700) {
      await capture(
        context,
        prefix + (enlarged ? 'forced-colors-text-200-' : '') + 'field',
        '/admin/field',
        (page) => page.getByText('Planned hikes', { exact: true }).first(),
        true,
        { enlarged },
      )
      if (!fieldGroups && !enlarged) fieldGroups = await checkFieldGroups(context, origin)
    }
  } finally {
    await context.close()
  }
}

try {
  // Timing contexts need a real HTTP cache. Block external hosts without request interception.
  browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const detail = { films }
  if (role === 'candidate') {
    detail.streaming = await checkStreaming(browser, origin, api, signIn)
    detail.images = await checkImages(browser, origin, api)
    console.log('Verified delayed cover delivery, reloads and accessible motion settings')
  }
  if (matrix === 'full') {
    detail.navigation = await measureNavigation(browser, origin, api)
    console.log('Measured cold and warm public journeys')
  }
  for (const width of JSON.parse(serializedWidths)) {
    for (const locale of matrix === 'full' ? ['en', 'sv', 'cs'] : [width <= 700 ? 'cs' : 'en'])
      await publicStates(width, locale)
    await adminStates(width)
  }
  if (matrix === 'full') {
    await publicStates(390, 'en', true)
    await adminStates(390, true)
  }
  if (role === 'candidate') {
    const reader = await contextFor(390, false, 'en')
    const context = await contextFor(1440, false, 'en')
    await browseHikes(reader, origin)
    await publishAsAdmin({
      context,
      reader,
      origin,
      password,
      locationId: LOCATION_ID,
      output,
      image: landscape,
    })
    console.log('Verified localized browsing, editorial publication and the admin proxy')
  }
  await writeFile(
    path.join(output, 'capture.json'),
    JSON.stringify({ browser: browser.version(), states, fieldGroups, detail }, null, 2),
  )
} catch (error) {
  console.error(error)
  await writeFile(
    path.join(output, 'capture.json'),
    JSON.stringify({ states, failure: error.message }, null, 2),
  )
  process.exitCode = 1
} finally {
  await browser?.close()
  if (server.connected) server.disconnect()
}
