import assert from 'node:assert/strict'

const profiles = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
}
const journey = {
  home: '/en',
  collection: '/en/hikes',
  detail: '/en/hikes/juniper',
  back: '/en/hikes',
}
const REPEATS = 5

// Installed before parsing. Element Timing provides the browser's paint timestamp. If
// Chromium omits it, report the next frame after the element became visible, explicitly labelled.
function observePaint() {
  if (window !== top) return
  const metrics = {
    heading: null,
    cover: null,
    lcpMs: null,
    cls: 0,
    restored: false,
  }
  window.navigationProbe = metrics
  addEventListener('pageshow', (event) => {
    metrics.restored = event.persisted
  })
  const detail = location.pathname === '/en/hikes/juniper'
  const targets = {
    heading: 'main h1',
    ...(detail && { cover: 'main header picture img' }),
  }
  const firstPaint = new Map()
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.identifier in targets && entry.renderTime > 0)
        firstPaint.set(entry.identifier, entry.renderTime)
    }
  }).observe({ type: 'element', buffered: true })
  new PerformanceObserver((list) => {
    metrics.lcpMs = list.getEntries().at(-1).startTime
  }).observe({ type: 'largest-contentful-paint', buffered: true })

  let first = 0,
    last = 0,
    score = 0
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue
      if (!score || entry.startTime - last >= 1000 || entry.startTime - first >= 5000) {
        first = entry.startTime
        score = 0
      }
      last = entry.startTime
      score += entry.value
      metrics.cls = Math.max(metrics.cls, score)
    }
  }).observe({ type: 'layout-shift', buffered: true })

  function inspect() {
    for (const [name, selector] of Object.entries(targets)) {
      if (metrics[name]) continue
      const el = document.querySelector(selector)
      if (!el) continue
      if (!el.hasAttribute('elementtiming')) el.setAttribute('elementtiming', name)
      const box = el.getBoundingClientRect()
      if (
        !box.width ||
        !box.height ||
        box.bottom <= 0 ||
        box.top >= innerHeight ||
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue
      if (name === 'cover' && !(el.complete && el.naturalWidth)) continue
      if (name === 'heading' && !el.textContent.trim()) continue
      requestAnimationFrame(() => {
        metrics[name] ??= {
          frameMs: performance.now(),
          value: name === 'cover' ? el.currentSrc : el.textContent.trim(),
        }
      })
    }
    if (Object.keys(targets).some((name) => !metrics[name])) requestAnimationFrame(inspect)
  }
  requestAnimationFrame(inspect)
  // Browser PerformanceEntry objects are not directly serializable over Playwright.
  window.readNavigationPaint = () =>
    Object.fromEntries(
      Object.keys(targets).map((name) => [
        name,
        {
          value: metrics[name].value,
          ms: firstPaint.get(name) ?? metrics[name].frameMs,
          source: firstPaint.has(name) ? 'element-render-time' : 'visible-frame',
        },
      ]),
    )
}

// Count on the network protocol so cross-origin fixture media is measured even without
// Timing-Allow-Origin. Only completed first-party requests for the current document count.
async function trackTransfers(page, allowed) {
  const session = await page.context().newCDPSession(page)
  await session.send('Network.enable')
  const { frameTree } = await session.send('Page.getFrameTree')
  let loader
  const requests = new Map()
  session.on('Network.requestWillBeSent', (event) => {
    if (event.frameId === frameTree.frame.id && event.type === 'Document') loader = event.loaderId
    if (loader && event.loaderId === loader && allowed.has(new URL(event.request.url).origin)) {
      requests.set(event.requestId, { cached: false, bytes: null })
    }
  })
  session.on('Network.requestServedFromCache', ({ requestId }) => {
    const row = requests.get(requestId)
    if (row) row.cached = true
  })
  session.on('Network.responseReceived', ({ requestId, response }) => {
    const row = requests.get(requestId)
    if (row && response.fromDiskCache) row.cached = true
  })
  session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    const row = requests.get(requestId)
    if (row) row.bytes = encodedDataLength
  })
  return {
    session,
    reset() {
      loader = undefined
      requests.clear()
    },
    read() {
      const rows = [...requests.values()]
      return {
        transferBytes: rows.reduce((sum, r) => sum + (r.bytes ?? 0), 0),
        requests: rows.length,
        cachedRequests: rows.filter((r) => r.cached).length,
        unfinishedRequests: rows.filter((r) => r.bytes === null).length,
      }
    },
  }
}

async function visit(page, route, origin, transfers) {
  transfers.reset()
  const response =
    route === 'back'
      ? await page.goBack({ waitUntil: 'load' })
      : await page.goto(origin + journey[route], { waitUntil: 'load' })
  assert.equal(new URL(page.url()).pathname, journey[route])
  assert.ok(response?.ok(), 'Expected a full-document response for ' + route)
  await page.waitForFunction((detail) => {
    const m = window.navigationProbe
    return m?.heading && (!detail || m.cover) && m.lcpMs !== null
  }, route === 'detail')
  const sample = await page.evaluate(async () => {
    const m = window.navigationProbe
    if (m.restored)
      throw new Error('Back restored a prior document; its LCP cannot measure this visit')
    await document.fonts.ready
    const inView = (el) => {
      const r = el.getBoundingClientRect()
      return r.width && r.height && r.bottom > 0 && r.top < innerHeight
    }
    await Promise.all(
      [...document.images].filter((el) => el.currentSrc && inView(el)).map((el) => el.decode()),
    )
    const entrance = document
      .getAnimations()
      .filter(
        (a) =>
          a.playState === 'running' &&
          a.effect?.target &&
          inView(a.effect.target) &&
          Number.isFinite(a.effect.getComputedTiming().endTime),
      )
    await Promise.allSettled(entrance.map((a) => a.finished))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const { heading, cover } = window.readNavigationPaint()
    const nav = performance.getEntriesByType('navigation')[0]
    const request = cover && performance.getEntriesByName(cover.value, 'resource')[0]
    if (cover && !request) throw new Error('Selected responsive cover has no resource timing')
    return {
      navigationType: nav.type,
      heading: heading.value,
      headingMs: heading.ms,
      headingSource: heading.source,
      coverUrl: cover ? new URL(cover.value).pathname + new URL(cover.value).search : null,
      coverRequestMs: request?.startTime ?? null,
      coverPaintMs: cover?.ms ?? null,
      coverPaintSource: cover?.source ?? null,
      lcpMs: m.lcpMs,
      cls: m.cls,
      requestToFirstByteMs: nav.responseStart - nav.requestStart,
      serverTiming: nav.serverTiming.map(({ name, duration }) => ({
        name,
        duration,
      })),
    }
  })
  if (route === 'back') assert.equal(sample.navigationType, 'back_forward')
  return { ...sample, ...transfers.read() }
}

function medians(samples) {
  const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
  const fields = [
    'headingMs',
    'coverRequestMs',
    'coverPaintMs',
    'lcpMs',
    'cls',
    'requestToFirstByteMs',
    'transferBytes',
    'cachedRequests',
  ]
  const result = Object.fromEntries(
    fields.map((key) => [
      key,
      samples.every((s) => s[key] !== null) ? median(samples.map((s) => s[key])) : null,
    ]),
  )
  const names = new Set(samples.flatMap((s) => s.serverTiming.map((t) => t.name)))
  result.serverTiming = Object.fromEntries(
    [...names].map((name) => {
      const values = samples.map((s) => s.serverTiming.find((t) => t.name === name)?.duration)
      return [name, values.every(Number.isFinite) ? median(values) : null]
    }),
  )
  return result
}

export async function measureNavigation(browser, origin, api) {
  origin = new URL(origin).origin
  const allowed = new Set([origin, new URL(api).origin])
  assert.ok(
    [...allowed].every((url) =>
      ['127.0.0.1', '[::1]', 'localhost'].includes(new URL(url).hostname),
    ),
  )
  const results = {}
  for (const [profile, viewport] of Object.entries(profiles)) {
    results[profile] = {}
    for (const cache of ['cold', 'warm']) {
      const samples = Object.fromEntries(Object.keys(journey).map((route) => [route, []]))
      // Cold contexts bypass the HTTP cache for every leg. One priming journey fills
      // the warm context; no request routing or interception disables Chromium's cache.
      const contexts = cache === 'cold' ? REPEATS : 1
      for (let index = 0; index < contexts; index++) {
        const context = await browser.newContext({
          viewport,
          hasTouch: profile === 'mobile',
          isMobile: profile === 'mobile',
          deviceScaleFactor: 1,
          ignoreHTTPSErrors: true,
          locale: 'en',
          timezoneId: 'UTC',
          serviceWorkers: 'block',
        })
        try {
          context.setDefaultTimeout(15000)
          context.setDefaultNavigationTimeout(30000)
          await context.addInitScript(observePaint)
          const page = await context.newPage()
          const transfers = await trackTransfers(page, allowed)
          await transfers.session.send('Network.setCacheDisabled', {
            cacheDisabled: cache === 'cold',
          })
          for (let n = cache === 'warm' ? 0 : 1; n <= (cache === 'warm' ? REPEATS : 1); n++) {
            for (const route of Object.keys(journey)) {
              const sample = await visit(page, route, origin, transfers)
              if (n > 0) samples[route].push(sample)
            }
          }
        } finally {
          await context.close()
        }
      }
      if (cache === 'warm')
        assert.ok(
          Object.values(samples)
            .flat()
            .some((s) => s.cachedRequests > 0),
          'Warm journey recorded no HTTP cache hits',
        )
      results[profile][cache] = Object.fromEntries(
        Object.entries(samples).map(([route, rows]) => [
          route,
          { samples: rows, median: medians(rows) },
        ]),
      )
    }
  }
  return {
    browser: browser.version(),
    locale: 'en',
    profiles,
    repeats: REPEATS,
    deviceScaleFactor: 1,
    throttling: 'native CPU and loopback network',
    cachePolicy: {
      cold: 'fresh context per journey, HTTP cache bypass for each leg',
      warm: 'one unmeasured priming journey, HTTP cache enabled',
    },
    journey,
    results,
  }
}
