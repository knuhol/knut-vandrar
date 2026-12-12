import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkStreaming(browser, origin, api) {
  const detail = origin + '/en/hikes/juniper'
  async function barrier(action) {
    const response = await fetch(api + '/visual-barrier?action=' + action, {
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

  const evidence = {}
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
      await page.locator('#map').getByText('The map couldn’t load').waitFor()
      evidence[held] = reads
      console.log('Streamed masthead while holding', held)
    } finally {
      await page.close()
    }
  }
  return evidence
}
