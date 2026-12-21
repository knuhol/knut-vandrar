import assert from 'node:assert/strict'

const PUBLISHED_HIKE = 'a0000000-0000-4000-8000-000000000001'

// Compare both elements in the same frame, including while keyboard focus is scrolling the editor.
async function bounds(...locators) {
  const elements = await Promise.all(locators.map((locator) => locator.elementHandle()))
  return locators[0]
    .page()
    .evaluate(
      (nodes) =>
        nodes.map((node) =>
          (node.closest('.MuiInputBase-root') ?? node).getBoundingClientRect().toJSON(),
        ),
      elements,
    )
}

async function follows(previous, next) {
  const [a, b] = await bounds(previous, next)
  assert.ok(
    b.top >= a.bottom,
    `Next control begins at ${b.top}, before previous control ends at ${a.bottom}`,
  )
}

async function checkIdentity(page, origin, width) {
  await page.setViewportSize({ width, height: 960 })
  // Simulate another editor changing the English translation before the metadata write.
  await page.route('**/translations/fields/hike/hiking_locality/**', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 412, json: { detail: 'Revision changed' } })
      : route.fallback(),
  )
  await page.goto(origin + '/admin/hikes/' + PUBLISHED_HIKE + '#journey')
  const general = page.getByRole('button', { name: 'General', exact: true })
  if ((await general.getAttribute('aria-expanded')) !== 'true') await general.click()
  const titleField = page.locator('[data-field="source.title"]')
  const titles = titleField.getByRole('textbox')
  const locality = page.locator('[data-field="source.hiking_locality"]')
  const localities = locality.getByRole('textbox')
  const english = localities.nth(1)
  await page.waitForFunction(
    () => document.querySelector('input[aria-label="Hiking locality · English"]')?.value,
  )
  const saved = await english.inputValue()
  const title = titles.nth(1)
  async function checkRows() {
    for (let i = 0; i < 3; i++) {
      if (width >= 1200) {
        const [titleBox, localityBox] = await bounds(titles.nth(i), localities.nth(i))
        assert.ok(
          Math.abs(titleBox.top - localityBox.top) < 1,
          'Corresponding language rows must align',
        )
      }
      if (i > 0) {
        await follows(titles.nth(i - 1), titles.nth(i))
        await follows(localities.nth(i - 1), localities.nth(i))
      }
    }
    if (width < 1200) await follows(titles.last(), localities.first())
  }
  await checkRows()
  if (width >= 1200) {
    const [left, right] = await bounds(titleField, locality)
    assert.equal(right.left - left.right, 16)
  }
  for (const control of [...(await titles.all()), ...(await localities.all())]) {
    assert.equal((await bounds(control))[0].height, 40, 'Resting language field height')
  }
  const savedTitle = await title.inputValue()
  await title.fill('A hike title long enough to wrap across several lines. '.repeat(5))
  assert.ok((await bounds(title))[0].height > 40)
  await checkRows()

  await title.fill(savedTitle)
  await english.fill('')
  const warning = locality.getByText('Missing translation', { exact: true })
  await warning.waitFor()
  await follows(english, warning)
  await follows(warning, localities.last())
  await checkRows()

  const edited = saved + ' (edit)'
  await english.fill(edited)
  for (const action of ['Keep my edit', 'Use saved text']) {
    await locality.getByRole('button', { name: /^English/ }).press('ArrowDown')
    const toggle = page.getByRole('dialog').getByRole('switch').first()
    await toggle.press('Space')
    const alert = locality.getByRole('alert')
    await alert.waitFor()
    await page.keyboard.press('Escape')
    const keep = locality.getByRole('button', { name: 'Keep my edit' })
    const restore = locality.getByRole('button', { name: 'Use saved text' })
    await keep.focus()
    // The conflict controls are actionable once the latest translation has been read.
    await keep.click({ trial: true })
    await restore.click({ trial: true })
    await follows(english, alert)
    for (const button of [keep, restore]) {
      await follows(alert, button)
      await follows(button, localities.last())
    }
    await checkRows()
    await locality.getByRole('button', { name: action }).press('Enter')
    await alert.waitFor({ state: 'hidden' })
    assert.equal(await english.inputValue(), action === 'Keep my edit' ? edited : saved)
  }

  // Exercise required-field validation in the same grid as optional-locality feedback.
  const source = titles.first()
  await source.fill('')
  await source.press('Control+Enter')
  await page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Title · Czech (source)"]')
        ?.getAttribute('aria-invalid') === 'true',
  )
  const helper = page.locator('[id="' + (await source.getAttribute('aria-describedby')) + '"]')
  await helper.waitFor()
  await follows(source, helper)
  await follows(helper, title)
  await checkRows()
}

export async function checkHikeIdentity(context, origin) {
  for (const width of [1440, 1200, 430]) {
    const page = await context.newPage()
    try {
      await checkIdentity(page, origin, width)
    } finally {
      await page.close()
    }
  }
}
