import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { checkHikeIdentity } from './hikeIdentity.mjs'
import { checkEditorialAccess } from './editorial.mjs'

const TEMPLATE_GPX = `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="fixture">
  <trk><name>Juniper trail</name><trkseg>
  <trkpt lat="59" lon="15"><ele>20</ele></trkpt>
  <trkpt lat="59.02" lon="15"><ele>30</ele></trkpt>
  </trkseg></trk></gpx>`
const RECORDED_GPX = `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="fixture">
  <trk><name>Juniper recording</name><trkseg>
  <trkpt lat="59" lon="15"><ele>20</ele><time>2026-06-07T08:00:00Z</time></trkpt>
  <trkpt lat="59.01" lon="15"><ele>57</ele><time>2026-06-07T08:20:00Z</time></trkpt>
  </trkseg></trk></gpx>`
const PUBLISHED_TITLE = 'Juniper morning walk'
const PUBLIC_PATH = '/en/hikes/juniper-morning-walk'

async function checkHikeLocation(page, origin, locale, directory, title, locality, fallback) {
  const collection = `/${locale}/${directory}`
  const detail = `${collection}/juniper`
  const withAssociation = `${collection}/pine-ridge`
  await page.goto(origin + collection)

  const card = page.locator(`a[data-link-kind="card"][href="${detail}"]`)
  const label = card.locator('h3 + p')
  assert.equal(await label.textContent(), locality)
  assert.equal(await label.locator('svg[aria-hidden="true"]').count(), 1)
  const associationCard = page.locator(`a[data-link-kind="card"][href="${withAssociation}"]`)
  await associationCard.getByRole('heading', { name: 'Pine ridge' }).waitFor()
  assert.equal(await associationCard.locator('h3 + p').textContent(), fallback)
  const emptyCard = page.locator(`a[data-link-kind="card"][href="${collection}/two-paths"]`)
  await emptyCard.waitFor()
  assert.equal(await emptyCard.locator('h3 + p').count(), 0)
  const originalViewport = page.viewportSize()
  let firstHeights
  for (const width of [1001, 1000, 320, 1001]) {
    await page.setViewportSize({ width, height: originalViewport.height })
    await page.evaluate(() => document.fonts.ready)
    const heights = await page
      .locator('#hike-collection [data-link-kind=card]')
      .evaluateAll((cards) =>
        cards.map((card) => {
          const [photo, title, footer] = [...card.children]
            .slice(-3)
            .map((node) => node.getBoundingClientRect())
          const box = card.getBoundingClientRect()
          const style = getComputedStyle(card)
          const parts = [...card.lastElementChild.children].map((node) => node.getBoundingClientRect())
          const heading = card.querySelector('h3').getBoundingClientRect()
          const place = card.querySelector('h3 + p')?.getBoundingClientRect()
          return {
            height: box.height,
            border: parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth),
            wrappedFooter: parts.length > 1 && parts[1].top >= parts[0].bottom,
            footerFits: parts.every((part) =>
              part.bottom <= footer.bottom + 0.1 && part.right <= footer.right + 0.1
            ),
            photoHeight: photo.height,
            photoWidth: photo.width,
            title: title.height,
            footer: footer.height,
            gap: place && place.top - heading.bottom,
            contentBottom: (place ?? heading).bottom - footer.top,
          }
        }),
      )
    const titleBudget = width >= 641 && width <= 1000 ? 159 : 137
    for (const item of heights) {
      assert.ok(Math.abs(item.photoHeight - (item.photoWidth * 267) / 350) < 0.1)
      assert.ok(Math.abs(item.title - titleBudget) < 0.1)
      assert.ok(item.footer >= 52 && item.footerFits && item.contentBottom <= 0.1)
      const footerHeight = item.wrappedFooter ? item.footer : 52
      const expectedHeight = (item.photoWidth * 267) / 350 + titleBudget + footerHeight + item.border
      assert.ok(Math.abs(item.height - expectedHeight) < 0.1, JSON.stringify({ width, locale, item, expectedHeight }))
      if (item.gap !== undefined) assert.ok(Math.abs(item.gap - 8) < 0.1)
    }
    if (width === 320 && locale === 'en') {
      assert.ok(heights.some((item) => item.wrappedFooter), 'Expected the long-distance footer to wrap')
    }
    if (width === 1001) {
      if (firstHeights) {
        heights.forEach((card, index) =>
          assert.ok(Math.abs(card.height - firstHeights[index].height) < 0.1),
        )
      } else {
        firstHeights = heights
      }
    }
  }
  await page.setViewportSize(originalViewport)

  await card.click()
  await page.waitForURL(origin + detail)
  const heading = page.getByRole('heading', {
    level: 1,
    name: title,
    exact: true,
  })
  await heading.waitFor()
  const hero = heading.locator('xpath=ancestor::header')
  const location = hero.locator('p:has(> svg.tabler-icon-map-pin)')
  assert.equal(await location.textContent(), locality)
  assert.equal(await location.locator('a').count(), 0)
  assert.equal(await page.locator('html').getAttribute('lang'), locale)
  const seoTitle = `${title} – ${locality} | Knut vandrar`
  await page.waitForFunction((expected) => document.title === expected, seoTitle)
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), seoTitle)
  const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
  assert.equal(new URL(canonical).pathname, detail)

  await page.goto(origin + withAssociation)
  await page.getByRole('heading', { level: 1, name: 'Pine ridge' }).waitFor()
  assert.equal(
    await page.locator('header p:has(> svg.tabler-icon-map-pin)').textContent(),
    fallback,
  )
  await page.waitForFunction(() => document.title === 'Pine ridge | Knut vandrar')
}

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

    for (const [locale, directory, title, locality, fallback] of [
      ['en', 'hikes', 'Juniper ridge', 'Juniper ridge', 'Juniper ridge'],
      ['sv', 'vandringar', 'Enåsen', 'Dalgången mellan Rövarleden och Järnsjöleden', 'Enåsleden'],
      ['cs', 'hiky', 'Jalovcový hřeben', 'Údolí pod hřebenem', 'Jalovcový hřeben'],
    ]) {
      await checkHikeLocation(page, origin, locale, directory, title, locality, fallback)
    }
  } finally {
    await page.close()
  }
}

async function checkUploads(request, proxy, headers, hikeId, image) {
  const gallery = proxy + '/hikes/' + hikeId + '/photos'
  const proposed = Buffer.alloc(6_000_000)
  image.copy(proposed)
  const binaryHeaders = {
    ...headers,
    'Content-Type': 'application/octet-stream',
  }
  const uploaded = await request.post(gallery, {
    headers: binaryHeaders,
    data: proposed,
  })
  assert.equal(uploaded.status(), 201, 'The gallery proxy must accept photos above 5 MB')
  const oversized = await request.post(gallery, {
    headers: binaryHeaders,
    data: Buffer.alloc(25_000_001),
  })
  assert.equal(oversized.status(), 413, 'The gallery proxy must enforce its 25 MB limit')
}

async function prepareRoute(request, proxy, headers, locationId) {
  // The searchable location and its reusable trail are prerequisites for the editorial journey.
  const created = await request.post(proxy + '/track-collections', {
    headers,
    data: {
      location_id: locationId,
      orientation: 'preserve',
      file: {
        filename: 'juniper-trail.gpx',
        content: Buffer.from(TEMPLATE_GPX).toString('base64'),
      },
    },
  })
  assert.equal(created.status(), 201, await created.text())
  const template = await created.json()
  const route = proxy + '/track-collections/' + template.id
  const stage = template.stages[0].id
  const names = await request.patch(route, {
    headers,
    data: {
      changes: [
        { path: ['stages', stage, 'start'], before: null, value: 'North gate' },
        { path: ['stages', stage, 'end'], before: null, value: 'South gate' },
      ],
    },
  })
  assert.ok(names.ok(), await names.text())
  const published = await request.put(route + '/publication', {
    headers,
    data: { published: true },
  })
  assert.ok(published.ok(), await published.text())
}

async function checkManualDistance(page, proxy, headers, locationId) {
  const request = page.request
  for (const withPlan of [true, false]) {
    const created = await request.post(proxy + '/hike-imports', {
      headers,
      data: {
        request_id: randomUUID(),
        location_id: locationId,
        template: withPlan
          ? {
              mode: 'custom',
              template_name: 'Manual distance regression',
              direction: 'forward',
              orientation: 'preserve',
              planning: {
                filename: 'manual-distance.gpx',
                content: Buffer.from(TEMPLATE_GPX).toString('base64'),
              },
            }
          : null,
      },
    })
    assert.equal(created.status(), 201, await created.text())
    const { id } = await created.json()
    const write = proxy + '/hikes/' + id
    const original = await (await request.get(write)).json()
    const distance = withPlan ? original.distance_km : 3.5
    assert.equal(original.automation.distance.source, withPlan ? 'planned' : null)
    assert.ok(distance > 0)

    await page.goto(new URL('/admin/hikes/' + id + '#route', proxy).href)
    const input = page.getByRole('spinbutton', { name: 'Distance (km)' })
    await input.waitFor()
    assert.equal(await input.inputValue(), withPlan ? String(distance) : '')
    const distanceSaved = () =>
      page.waitForResponse(
        (response) => response.url() === write && response.request().method() === 'PATCH',
      )
    if (withPlan) {
      // A second editor changes the distance just before the equal-distance write reaches the API.
      let competingWriteSent = false
      await page.route(write, async (route) => {
        if (route.request().method() === 'PATCH' && !competingWriteSent) {
          competingWriteSent = true
          const concurrent = await request.patch(write, {
            headers,
            data: {
              context: { published: false, status: 'planned' },
              changes: [{ path: ['distance_km'], before: distance, value: distance + 1 }],
            },
          })
          assert.ok(concurrent.ok(), await concurrent.text())
        }
        await route.continue()
      })
    }
    let [saved] = await Promise.all([distanceSaved(), input.fill(String(distance))])
    if (withPlan) {
      assert.equal(saved.status(), 412, await saved.text())
      const conflict = page.getByRole('alert').filter({ hasText: 'distance_km' })
      await conflict.waitFor()
      const message = await conflict.textContent()
      assert.ok(message.includes('Your value · ' + String(distance)))
      assert.ok(message.includes('Saved value · ' + String(distance + 1)))
      assert.equal(await input.inputValue(), String(distance))
      const [retried] = await Promise.all([
        distanceSaved(),
        page.getByRole('button', { name: 'Keep my edit' }).click(),
      ])
      saved = retried
    }
    assert.ok(saved.ok(), await saved.text())
    assert.equal((await saved.json()).automation.distance.source, 'manual')

    const complete = await request.patch(write, {
      headers,
      data: {
        context: { published: false, status: 'planned' },
        changes: Object.entries({
          status: 'completed',
          actual_start_at: '2026-06-07T08:00:00Z',
          actual_end_at: '2026-06-07T11:00:00Z',
        }).map(([field, value]) => ({ path: [field], before: original[field], value })),
      },
    })
    assert.ok(complete.ok(), await complete.text())
    if (withPlan) {
      const automated = await request.put(write + '/automation/distance', {
        headers,
        data: { enabled: true },
      })
      assert.ok(automated.ok(), await automated.text())
      const distanceAutomation = (await automated.json()).automation.distance
      assert.equal(distanceAutomation.enabled, true)
      assert.equal(distanceAutomation.source, 'planned')
    }
    await page.reload()
    assert.equal(await input.inputValue(), String(distance))
    const collection = await request.get(proxy + '/hikes/collection-drafts?locale=en')
    assert.ok(collection.ok(), await collection.text())
    const hike = (await collection.json()).find((item) => item.id === id)
    assert.equal(hike.distance_km, distance)
    assert.equal(hike.category, 'day')
    const filtered = await request.get(proxy + '/hikes?category=day&limit=100')
    assert.ok(filtered.ok(), await filtered.text())
    assert.ok((await filtered.json()).items.some((item) => item.id === id))

    await page.goto(new URL('/en/hikes', proxy).href)
    const card = page.locator(`#draft-hikes a[data-link-kind="card"][href="/en/hikes/${hike.slug}"]`)
    await card.getByText('Day hike', { exact: true }).waitFor()
    const distanceLabel = `${Math.round(distance)} km`
    await card.getByText(distanceLabel, { exact: true }).waitFor()
    await card.click()
    await page
      .getByRole('region', { name: 'This hike' })
      .getByText(distanceLabel, { exact: true })
      .waitFor()
  }
}

async function documentHike(page, proxy) {
  await page.locator('a[href="/admin/hikes/new"]').first().click()
  await page.getByRole('button', { name: 'Document a past hike' }).click()
  await page.getByRole('combobox', { name: 'Hiking location' }).click()
  await page.getByRole('option', { name: 'Jalovcový hřeben' }).click()
  await page.getByRole('button', { name: 'Optional preparation' }).click()
  await page.getByRole('combobox', { name: 'Route template source' }).click()
  await page.getByRole('option', { name: 'Use an existing route template' }).click()
  await page.getByRole('radio', { name: 'Forward · North gate → South gate' }).check()
  await page.getByLabel('Actual route (GPX or ZIP)', { exact: true }).setInputFiles({
    name: 'juniper-recording.gpx',
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(RECORDED_GPX),
  })
  await page.getByText('juniper-recording.gpx · 2 points', { exact: true }).waitFor()
  const [created] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === proxy + '/hike-imports' && response.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Create hike', exact: true }).click(),
  ])
  assert.equal(created.status(), 201, await created.text())
  const { id } = await created.json()
  await page.waitForURL(new URL('/admin/hikes/' + id, proxy).href)
  return id
}

async function editDraft(page, writeUrl) {
  const general = page.getByRole('button', { name: 'General', exact: true })
  if ((await general.getAttribute('aria-expanded')) !== 'true') await general.click()
  const title = page.getByRole('textbox', {
    name: 'Title · Czech (source)',
    exact: true,
  })
  assert.equal(await title.inputValue(), 'Juniper recording')
  await page.getByRole('button', { name: 'Add tags' }).click()
  await page.getByRole('textbox', { name: 'Search tags' }).fill('Les')
  await page.getByRole('button', { name: 'Add Les' }).click()
  const swedish = page.getByRole('textbox', { name: 'Title · Swedish' })
  const english = page.getByRole('textbox', {
    name: 'Title · English',
    exact: true,
  })
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: 1440, height: originalViewport.height })
  const englishLocality = page.getByRole('textbox', { name: 'Hiking locality · English' })
  const swedishLocality = page.getByRole('textbox', { name: 'Hiking locality · Swedish' })
  const control = (locator) =>
    locator.evaluate((node) => {
      const box = node.closest('.MuiInputBase-root').getBoundingClientRect()
      return { top: box.top, height: box.height }
    })
  for (const [title, locality] of [
    [english, englishLocality],
    [swedish, swedishLocality],
  ]) {
    const box = await control(title)
    assert.equal(box.height, 40)
    assert.ok(Math.abs(box.top - (await control(locality)).top) < 0.1)
  }
  for (const target of [english, swedish]) {
    await target.waitFor()
    const short = await target.evaluate((node) => node.clientHeight)
    await target.fill(
      'A longer translation that should wrap within the available field width. '.repeat(3),
    )
    const expanded = await target.evaluate((node) => ({
      height: node.clientHeight,
      fits: node.scrollWidth <= node.clientWidth + 1,
    }))
    assert.ok(
      expanded.height > short && expanded.fits,
      'Translation should grow without horizontal scrolling',
    )
  }
  assert.ok(Math.abs((await control(swedish)).top - (await control(swedishLocality)).top) < 0.1)
  await page.setViewportSize(originalViewport)
  const swedishTitle = 'Morgonvandring vid Enåsen'
  const czechTitle = 'Ranní výšlap u jalovců'
  await title.fill(czechTitle)
  await swedish.fill(swedishTitle)
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === writeUrl &&
        response.request().method() === 'PATCH' &&
        response.request().postData()?.includes(PUBLISHED_TITLE),
    ),
    english.fill(PUBLISHED_TITLE),
  ])
  assert.ok(saved.ok(), await saved.text())
  await page.getByRole('heading', { name: czechTitle, exact: true }).first().waitFor()
  await page.reload()
  if ((await general.getAttribute('aria-expanded')) !== 'true') await general.click()
  assert.equal(await title.inputValue(), czechTitle, 'The draft edit did not survive reload')
  assert.equal(await swedish.inputValue(), swedishTitle)
  assert.equal(await english.inputValue(), PUBLISHED_TITLE)
}

async function publishHike(page, proxy, hikeId) {
  await page.getByRole('button', { name: 'Publish hike', exact: true }).click()
  const [published] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().startsWith(proxy + '/hike-imports/' + hikeId + '/publish?') &&
        response.request().method() === 'POST',
    ),
    page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click(),
  ])
  assert.ok(published.ok(), await published.text())
}

async function verifyPublicHike(reader, origin, logoSizes) {
  const page = await reader.newPage()
  try {
    await page.goto(origin + '/en/hikes')
    await page.getByRole('link', { name: PUBLISHED_TITLE, exact: true }).click()
    await page.waitForURL(origin + PUBLIC_PATH)
    await page.getByRole('heading', { level: 1, name: PUBLISHED_TITLE }).waitFor()
    await page.getByText('1 km', { exact: true }).first().waitFor()
    await page.getByText('37 m', { exact: true }).first().waitFor()
    const logo = page.locator('#trail img[src*="/logo"]')
    await logo.scrollIntoViewIfNeeded()
    await logo.evaluate((image) => image.decode())
    for (const [width, expectedWidth, expectedHeight] of logoSizes) {
      await page.setViewportSize({ width, height: 800 })
      const box = await logo.boundingBox()
      assert.equal(Math.round(box.width), expectedWidth)
      assert.equal(Math.round(box.height), expectedHeight)
      assert.ok(box.x >= 0 && box.x + box.width <= width)
    }
  } finally {
    await page.close()
  }
}

async function checkProxyRoutes(request, proxy, headers, locationId) {
  const unsupported = await request.get(proxy + '/not-an-api')
  assert.equal(unsupported.status(), 404, 'The proxy must reject unlisted routes')
  assert.equal(await unsupported.text(), '', 'The proxy must reject before forwarding upstream')
  const unsupportedMethod = await request.post(proxy + '/hikes/collection', {
    headers,
    data: {},
  })
  assert.equal(
    unsupportedMethod.status(),
    404,
    'A read route must not gain an unlisted write method',
  )

  const logo = proxy + '/locations/' + locationId + '/logo'
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
  const uploaded = await request.put(logo, {
    headers: { ...headers, 'Content-Type': 'image/svg+xml' },
    data: svg,
  })
  assert.ok(uploaded.ok(), await uploaded.text())
  const response = await request.get(logo)
  assert.equal(response.status(), 200)
  assert.equal(response.headers()['content-type'], 'image/svg+xml')
  assert.equal(
    response.headers()['content-security-policy'],
    "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'The SVG sandbox policy must survive the admin proxy',
  )
  return (await uploaded.json()).image_revision
}

export async function publishAsAdmin({ context, reader, origin, password, locationId, image }) {
  const page = await context.newPage()
  const auth = origin + '/api/admin/auth'
  const proxy = origin + '/api/admin/backend'
  const listing = proxy + '/admin-listings/hikes'
  const headers = { Origin: origin }
  try {
    assert.equal((await context.request.get(listing)).status(), 401)
    const malformed = await context.request.get(listing, {
      headers: { Cookie: 'admin_session=malformed' },
    })
    assert.equal(malformed.status(), 401, 'A malformed session must fail closed')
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
      (
        await context.request.post(auth, {
          headers,
          data: { password: 'bad-password' },
        })
      ).status(),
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

    const editorial = await context.newPage()
    try {
      await checkEditorialAccess(editorial, origin)
    } finally {
      await editorial.close()
    }
    await checkHikeIdentity(context, origin)
    await checkManualDistance(page, proxy, headers, locationId)
    await page.goto(origin + '/admin/hikes')
    await prepareRoute(context.request, proxy, headers, locationId)
    const hikeId = await documentHike(page, proxy)
    const write = proxy + '/hikes/' + hikeId
    assert.equal(
      (await context.request.patch(write, { headers: crossOrigin, data: {} })).status(),
      403,
    )
    await editDraft(page, write)
    assert.equal((await reader.request.get(origin + PUBLIC_PATH)).status(), 404)
    await publishHike(page, proxy, hikeId)
    const revision = await checkProxyRoutes(context.request, proxy, headers, locationId)
    await verifyPublicHike(reader, origin, [
      [1280, 178, 178],
      [320, 150, 150],
    ])
    const replacement = await context.request.put(
      proxy + '/locations/' + locationId + '/logo?expected=' + revision,
      {
        headers: { ...headers, 'Content-Type': 'image/svg+xml' },
        data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"><rect width="10" height="20"/></svg>',
      },
    )
    assert.ok(replacement.ok(), await replacement.text())
    await verifyPublicHike(reader, origin, [
      [1280, 98, 196],
      [320, 84, 168],
    ])
    await checkUploads(context.request, proxy, headers, hikeId, image)
    assert.equal((await context.request.delete(auth, { headers: crossOrigin })).status(), 403)
    assert.equal((await context.request.get(listing)).status(), 200)
    assert.equal((await context.request.delete(auth, { headers })).status(), 200)
    assert.equal((await context.request.get(listing)).status(), 401)
    let rejected
    for (let attempt = 0; attempt < 8; attempt++) {
      rejected = await context.request.post(auth, {
        headers,
        data: { password: 'bad-password' },
      })
      if (rejected.status() === 429) break
      assert.equal(rejected.status(), 401)
    }
    assert.equal(rejected.status(), 429, 'Repeated failed sign-ins must be rate limited')
    assert.equal(rejected.headers()['retry-after'], '900')
  } finally {
    await page.close()
  }
}
