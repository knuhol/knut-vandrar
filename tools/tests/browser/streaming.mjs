import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkStreaming(browser, origin, api, signIn) {
  const detail = origin + '/en/hikes/juniper'
  async function barrier(action) {
    const response = await fetch(api + '/browser-barrier?action=' + action, {
      method: 'POST',
    })
    assert.ok(response.ok, 'Fixture did not reach the ' + action + ' barrier')
    return response.json()
  }

  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  try {
    const alias = await context.request.get(origin + '/en/hikes/old-juniper', {
      maxRedirects: 0,
    })
    assert.equal(alias.status(), 308)
    assert.equal(new URL(alias.headers().location, origin).href, detail)
    for (const slug of ['private-ridge', 'missing-ridge']) {
      const unavailable = await context.request.get(origin + '/en/hikes/' + slug)
      assert.equal(unavailable.status(), 404)
      assert.doesNotMatch(
        await unavailable.text(),
        /Unpublished ridge notes|Private research notes/,
      )
    }
  } finally {
    await context.close()
  }

  for (const held of ['gallery', 'neighbors', 'map']) {
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
    })
    page.setDefaultTimeout(10000)
    try {
      await barrier(held)
      const images = []
      page.on('request', (request) => {
        if (request.resourceType() === 'image') images.push(request.url())
      })
      // A committed response can still be streaming. Load and DOMContentLoaded wait for its end.
      let reads
      try {
        const [response] = await Promise.all([
          page.goto(detail, { waitUntil: 'commit', timeout: 10000 }),
          barrier('wait').then(async (started) => {
            if (started.includes('combined')) {
              await delay(1000)
              throw new Error('Masthead still requests combined page content')
            }
          }),
        ])
        assert.equal(response.status(), 200)
        const heading = page.getByRole('heading', {
          level: 1,
          name: 'Juniper ridge',
        })
        await heading.waitFor()
        const cover = page.locator('header picture img[alt="Juniper ridge"]')
        await cover.waitFor()
        await cover.evaluate((image) => image.decode())
        const selected = await cover.evaluate((image) => image.currentSrc)
        assert.ok(
          selected && images.includes(selected),
          'Selected cover was not requested before release',
        )
        // Exercise a sustained stall independently of browser or server scheduling speed.
        await delay(1000)
        assert.equal(await page.evaluate(() => document.readyState), 'loading')
      } finally {
        reads = await barrier('release')
      }
      assert.deepEqual(reads.sort(), ['essential', 'gallery', 'map', 'neighbors'])
      await page.waitForLoadState('domcontentloaded')
      await page.locator('#photos').waitFor()
      await page.locator('#map').getByText('Couldn’t load the map').waitFor()
      console.log('Streamed masthead while holding', held)
    } finally {
      await page.close()
    }
  }
  for (const failed of ['gallery', 'neighbors']) {
    const page = await browser.newPage({ ignoreHTTPSErrors: true })
    try {
      await barrier('fail-' + failed)
      const response = await page.goto(detail)
      assert.equal(response.status(), 200)
      if (failed === 'gallery') {
        await page.getByText('Couldn’t load the photos. Try again.').waitFor()
      } else {
        await page.locator('main #photos').waitFor()
      }
      await page.getByRole('heading', { level: 1, name: 'Juniper ridge' }).waitFor()
      await page.locator('article#story').getByText('Across an open ridge.').first().waitFor()
    } finally {
      const reads = await barrier('release')
      await page.close()
      assert.ok(reads.includes(failed))
    }
  }

  for (const fragment of ['story', 'photos']) {
    const reader = await browser.newPage({ ignoreHTTPSErrors: true, javaScriptEnabled: false })
    try {
      const url = detail + '#' + fragment
      const documents = []
      reader.on('request', (request) => {
        if (request.isNavigationRequest()) documents.push(request.url())
      })
      await reader.goto(url)
      await reader.locator('#photos button[aria-haspopup="dialog"]').first().waitFor()
      assert.equal(reader.url(), url, 'No-script deep links must keep their fragment')
      assert.equal(documents.length, 1)
      const story = await reader.locator('main article#story').boundingBox()
      const gallery = await reader.locator('#photos').boundingBox()
      const trail = await reader.locator('#trail').boundingBox()
      const footer = await reader.locator('body > footer').boundingBox()
      assert.ok(story && gallery && trail && footer)
      assert.ok(story.y < gallery.y && gallery.y < trail.y && trail.y < footer.y)
      assert.ok(await reader.evaluate(() => scrollY > 0), 'Scroll to the bookmarked section')
      assert.equal(
        await reader.locator('header picture img[alt="Juniper ridge"]').isVisible(),
        true,
      )
    } finally {
      await reader.close()
    }
  }
  const editor = await browser.newContext({ ignoreHTTPSErrors: true, javaScriptEnabled: false })
  try {
    await signIn(editor)
    const page = await editor.newPage()
    await page.goto(detail)
    await page.keyboard.press('Tab')
    assert.ok(
      await page.locator('a[href="#content"]').evaluate((link) => link === document.activeElement),
    )
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('main :focus').count(), 'Skip must move focus to content')
    const navigation = page.locator('nav#adjacent-hikes')
    await navigation.locator('a[href="/en/hikes/pine-ridge"]').waitFor({ timeout: 5000 })
    assert.equal(await navigation.locator('a[href="/en/hikes/private-ridge"]').count(), 0)
    const main = await page.locator('main').ariaSnapshot()
    assert.ok(
      main.includes('Open photo 1') && main.includes('More hikes'),
      'Scriptless sections must remain in the main landmark',
    )
    assert.ok(main.indexOf('Open photo 1') < main.indexOf('More hikes'))
  } finally {
    await editor.close()
  }
}
