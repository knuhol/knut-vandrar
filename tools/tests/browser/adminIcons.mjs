import assert from 'node:assert/strict'

const TREE_PATH = 'M16 5l3 3l-2 1l4 4l-3 1l4 4h-9'
const MOUNTAIN_PATH = 'M7.5 11l2 2.5l2.5 -2.5l2 3l2.5 -2'
const ICON_ASSET = '**/assets/tag-icons/outline-*.json'

function tagLink(page, name) {
  return page.getByRole('link', { name, exact: true })
}

async function checkListing(page) {
  const tree = tagLink(page, 'Les').locator('svg[width="20"][height="20"]')
  const mountain = tagLink(page, 'Hory').locator('svg[width="20"][height="20"]')
  await Promise.all([
    tree.locator(`path[d="${TREE_PATH}"]`).waitFor({ state: 'attached' }),
    mountain.locator(`path[d="${MOUNTAIN_PATH}"]`).waitFor({ state: 'attached' }),
    tagLink(page, 'Orientační bod').locator('svg.icon-tabler-tag').waitFor(),
  ])
  assert.equal(await tree.getAttribute('stroke'), 'currentColor')
}

async function checkEditor(page) {
  const field = page.locator('[data-editor-input]').filter({
    has: page.getByRole('button', { name: 'Choose an icon', exact: true }),
  })
  await field
    .locator(`svg[width="20"][height="20"] path[d="${TREE_PATH}"]`)
    .waitFor({ state: 'attached' })
}

export async function checkAdminIcons(browser, origin, signIn) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  context.setDefaultTimeout(10000)
  try {
    await signIn(context)
    const page = await context.newPage()
    await page.goto(origin + '/admin/tags')
    await checkListing(page)
    for (let reload = 0; reload < 3; reload += 1) {
      await page.reload()
      await checkListing(page)
    }

    const forest = tagLink(page, 'Les')
    const editorPath = await forest.getAttribute('href')
    const documentStart = await page.evaluate(() => performance.timeOrigin)
    await forest.click()
    await checkEditor(page)
    assert.equal(await page.evaluate(() => performance.timeOrigin), documentStart)

    await page.goto(new URL(editorPath, origin).href)
    await checkEditor(page)
  } finally {
    await context.close()
  }

  const cold = await browser.newContext({ ignoreHTTPSErrors: true })
  cold.setDefaultTimeout(10000)
  const release = Promise.withResolvers()
  try {
    await signIn(cold)
    const page = await cold.newPage()
    const attempts = new Map()
    await page.route(ICON_ASSET, async (route) => {
      const url = route.request().url()
      const count = (attempts.get(url) ?? 0) + 1
      attempts.set(url, count)
      if (count === 1) {
        await release.promise
        await route.fulfill({ status: 503 })
      } else {
        await route.continue()
      }
    })
    const requested = page.waitForRequest(ICON_ASSET)
    await page.goto(origin + '/admin/tags', { waitUntil: 'domcontentloaded' })
    await requested
    await tagLink(page, 'Les').locator('svg.icon-tabler-tag').waitFor()
    await tagLink(page, 'Hory').locator('svg.icon-tabler-tag').waitFor()
    release.resolve()
    await checkListing(page)
    assert.deepEqual([...attempts.values()], [2, 2])
  } finally {
    release.resolve()
    await cold.close()
  }
  console.log('Verified admin icons on direct loads, reloads, client navigation and asset retry')
}
