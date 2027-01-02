/** Check public and editor journeys in Chromium. */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

import { checkAdminIcons } from './adminIcons.mjs'
import { checkFieldGroups } from './field.mjs'
import { checkFilmControls, filmPanel } from './film.mjs'
import { checkImages } from './images.mjs'
import { browseHikes, publishAsAdmin } from './journeys.mjs'
import { checkNotFoundLanguage } from './notFoundLanguage.mjs'
import { serve } from './server.mjs'
import { checkStreaming } from './streaming.mjs'

const api = new URL(process.env.INTERNAL_API_URL).origin
const FIXTURE_TIME = '2026-06-08T12:00:00Z'
const origin = process.env.BROWSER_ORIGIN
const password = process.env.BROWSER_PASSWORD
const server = await serve(origin, process.env.BROWSER_UPSTREAM)
const slugs = { en: 'hikes', sv: 'vandringar', cs: 'hiky' }
const titles = { en: 'Juniper ridge', sv: 'Enåsen', cs: 'Jalovcový hřeben' }
const LOCATION_ID = 'b0000000-0000-4000-8000-000000000001'
const landscape = Buffer.from(await (await fetch(api + '/browser-landscape.png')).arrayBuffer())
// Tile requests are fulfilled by the runner. No real tile, glyph or terrain service is contacted.
const tile = Buffer.from(await (await fetch(api + '/browser-tile.png')).arrayBuffer())
const dem = Buffer.from(await (await fetch(api + '/browser-dem.png')).arrayBuffer())
const tileHeaders = { 'Access-Control-Allow-Origin': '*' }
let browser
let editorSession

async function ready(page, target, admin) {
  await target.waitFor({ state: 'visible' })
  await page.evaluate(() => document.fonts.ready)
  await target.scrollIntoViewIfNeeded()
  await page.evaluate(async () => {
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
      const sentinel = document.querySelector('[data-section-navigation]')
      const submenu = document.getElementById('header-submenu')
      const headerHeight = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--header-height'),
      ) || 0
      const reading = sentinel.getBoundingClientRect().top <= headerHeight + 1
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
  assert.ok(
    box.y < page.viewportSize().height && box.y + box.height > 0,
    'Target is outside the viewport',
  )
}

async function checkPage(
  context,
  key,
  pathname,
  select,
  admin,
  { enlarged = false, interact } = {},
) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.clock.setFixedTime(new Date(FIXTURE_TIME))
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
    await ready(page, target, admin)
    if (interact) await interact(page, target)
    assert.deepEqual(errors, [], key + ' browser errors')
    console.log('Verified', key)
  } catch (error) {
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

async function checkAnalyticsOptOut() {
  const context = await contextFor(390, false, 'cs')
  const url = origin + '/analytics/opt-out'
  try {
    const anonymous = await context.request.get(url, { maxRedirects: 0 })
    assert.equal(anonymous.status(), 307)
    assert.equal(new URL(anonymous.headers().location, origin).pathname, '/admin')
    assert.match(anonymous.headers()['x-robots-tag'], /noindex/)

    await signIn(context)
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'sv', url: origin }])
    const page = await context.newPage()
    const response = await page.goto(url)
    assert.equal(response?.status(), 200)
    assert.equal(await page.locator('html').getAttribute('lang'), 'en')
    assert.match(await page.title(), /^Website analytics/)
    assert.equal(await page.getByRole('link', { name: 'Home', exact: true }).getAttribute('href'), '/sv')
    assert.match(response.headers()['cache-control'], /no-store/)
    assert.match(response.headers()['x-robots-tag'], /noindex/)
    assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/)
    await page.getByText('Your analytics opt-out was saved in this browser.').waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('umami.disabled')), '1')
    await page.getByRole('button', { name: 'Turn analytics back on' }).click()
    await page.getByText('Your analytics opt-out was removed from this browser.').waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('umami.disabled')), null)

    await page.reload()
    await page.getByText('Your analytics opt-out was saved in this browser.').waitFor()
    const cookies = await context.cookies(url)
    const logout = await context.request.delete(origin + '/api/admin/auth', {
      headers: { Origin: origin },
    })
    assert.equal(logout.status(), 200)
    await page.goto(origin + '/en')
    assert.equal(await page.evaluate(() => localStorage.getItem('umami.disabled')), '1')
    await context.addCookies(cookies)
    const revoked = await context.request.get(url, { maxRedirects: 0 })
    assert.equal(revoked.status(), 307)
    assert.equal(new URL(revoked.headers().location, origin).pathname, '/admin')
  } finally {
    await context.close()
  }
}

async function contextFor(width, authenticated, locale, forcedColors = 'none', timezoneId = 'UTC') {
  const context = await browser.newContext({
    ...(authenticated && editorSession ? { storageState: editorSession } : {}),
    viewport: { width, height: width <= 700 ? 844 : 900 },
    deviceScaleFactor: 1,
    locale,
    timezoneId,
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
            tiles: [api + '/browser-vector/{z}/{x}/{y}.pbf'],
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
    if (url.origin === api && url.pathname.startsWith('/browser-vector/')) {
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

async function checkAboutCollage(page) {
  const result = await page.locator('main header[data-header-backdrop]').evaluate((hero) => {
    const artwork = hero.querySelector(':scope > [aria-hidden="true"]')
    const lead = hero.querySelector(':is(h1, div:has(> h1)) + p')
    const initialHeight = artwork.getBoundingClientRect().height
    // Exercise copy long enough to make the background grow with the content.
    const introduction = lead.textContent + ' '
    lead.textContent = introduction.repeat(Math.ceil(2400 / introduction.length))
    const { height, bottom } = artwork.getBoundingClientRect()
    const imageStyle = getComputedStyle(artwork, '::before')
    const imageStart = parseFloat(imageStyle.top)
    const imageEnd = imageStart + parseFloat(imageStyle.height)
    return {
      initialHeight,
      height,
      bottomGap: hero.getBoundingClientRect().bottom - bottom,
      imageCoversArtwork:
        imageStyle.backgroundImage !== 'none' &&
        imageStyle.backgroundSize === 'cover' &&
        imageStart <= 1 &&
        imageEnd >= height - 1,
    }
  })
  assert.ok(result.height > result.initialHeight, 'About fixture did not grow')
  assert.ok(Math.abs(result.bottomGap) < 1, 'Collage box ends before the hero')
  assert.ok(result.imageCoversArtwork, 'Collage image ends before the hero')
}

async function checkLocationAuthor(page, portrait) {
  const panel = page.locator('section').filter({ has: portrait })
  const image = portrait.locator('img')
  const [photo, heading, banner] = await Promise.all([
    image.boundingBox(),
    panel.getByRole('heading', { level: 2 }).boundingBox(),
    panel.boundingBox(),
  ])

  assert.ok(photo && heading && banner, 'Location author introduction is visible')
  assert.ok(
    photo.x >= heading.x + heading.width - 1 &&
      photo.y >= banner.y &&
      photo.y + photo.height <= banner.y + banner.height,
    'The portrait stays in its own column inside the banner',
  )
  assert.equal(await image.evaluate((img) => getComputedStyle(img).borderRadius), '50%')
  assert.equal(await portrait.evaluate((link) => getComputedStyle(link).backgroundImage), 'none')
  await portrait.tap()
  await page.waitForURL(origin + '/cs/o-mne')
}

async function publicStates(width, locale, enlarged = false) {
  const context = await contextFor(width, false, locale)
  const collection = '/' + locale + '/' + slugs[locale]
  const prefix = 'public-' + locale + '-' + width + '-'
  try {
    if (!enlarged && locale === 'cs' && width === 390) {
      await checkPage(
        context,
        prefix + 'locations-author',
        '/cs/lokality',
        (page) => page.locator('a[data-link-kind="portrait"]'),
        false,
        { interact: checkLocationAuthor },
      )
    }
    if (!enlarged && locale === 'en' && width === 1440) {
      await checkPage(
        context,
        prefix + 'home',
        '/' + locale,
        (page) => page.getByRole('heading', { level: 1 }),
        false,
      )
      // Keep the original home fixture. Load the project's own poster for the scrolled view.
      await context.route(origin + '/brand/featured-film.png', (route) => route.continue())
      const film = prefix + 'film'
      await checkPage(context, film, '/' + locale, filmPanel, false, {
        interact: checkFilmControls,
      })
    }
    if (!enlarged) {
      await checkPage(
        context,
        prefix + 'collection',
        collection,
        (page) => page.getByRole('heading', { name: titles[locale], exact: true }).first(),
        false,
      )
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
        await checkPage(
          context,
          prefix + name,
          '/' + locale + '/' + slug,
          (page) => page.getByRole('heading', { level: 1 }),
          false,
          { interact: name === 'about' ? checkAboutCollage : undefined },
        )
      }
      if (locale === 'en') {
        await checkPage(
          context,
          prefix + 'preview',
          '/preview',
          (page) => page.locator('#preview-title'),
          false,
        )
        await checkPage(
          context,
          prefix + 'language-menu',
          '/en',
          async (page) => {
            const trigger = page.getByRole('button', {
              name: 'Language',
              exact: true,
            })
            await ready(page, trigger, false)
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
      await checkPage(
        context,
        prefix + 'story',
        collection + '/juniper',
        async (page) => {
          const story = page.locator('article#story')
          await story.getByText('Across an open ridge.', { exact: true }).first().waitFor()
          // Scroll only once the independently streamed gallery below the story has its layout.
          await page.locator('#photos button[aria-haspopup="dialog"]').first().waitFor()
          await page.evaluate(() => document.fonts.ready)
          const trail = story.locator('..').locator('svg:has(pattern)')
          assert.equal(await trail.count(), 1, 'Expected one footstep trail')
          assert.equal(await trail.isVisible(), width === 1440, 'Unexpected footstep visibility')
          return story
        },
        false,
      )
    }
    await checkPage(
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
    if (!enlarged && width > 700) {
      await checkPage(
        context,
        prefix + 'list',
        '/admin/locations',
        (page) => page.getByRole('link', { name: titles.cs, exact: true }).first(),
        true,
      )
      await checkPage(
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
    if (!enlarged && width <= 700) {
      await checkPage(
        context,
        prefix + 'portal',
        '/admin/locations',
        async (page) => {
          await page.getByRole('button', { name: 'Location list options' }).click()
          return page.getByRole('dialog')
        },
        true,
      )
      await checkPage(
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
    if (width <= 700) {
      await checkPage(
        context,
        prefix + (enlarged ? 'forced-colors-text-200-' : '') + 'field',
        '/admin/field',
        (page) => page.getByText('Planned hikes', { exact: true }).first(),
        true,
        { enlarged },
      )
      if (!enlarged) await checkFieldGroups(context, origin)
    }
  } finally {
    await context.close()
  }
}

try {
  browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  await checkNotFoundLanguage(browser, origin)
  await checkAnalyticsOptOut()
  console.log('Verified admin-only, unlisted analytics opt-out and re-enable')
  await checkAdminIcons(browser, origin, signIn)
  await checkStreaming(browser, origin, api, signIn)
  await checkImages(browser, origin, api)
  console.log('Verified delayed cover delivery, reloads and accessible motion settings')
  await publicStates(390, 'cs')
  await publicStates(390, 'en')
  await publicStates(1440, 'en')
  await publicStates(390, 'en', true)
  await adminStates(390)
  await adminStates(1440)
  await adminStates(390, true)
  const reader = await contextFor(390, false, 'en')
  const context = await contextFor(1440, false, 'en', 'none', 'Europe/Stockholm')
  await browseHikes(reader, origin)
  await publishAsAdmin({
    context,
    reader,
    origin,
    password,
    locationId: LOCATION_ID,
    image: landscape,
  })
  console.log('Verified localized browsing, editorial publication and the admin proxy')
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
}
