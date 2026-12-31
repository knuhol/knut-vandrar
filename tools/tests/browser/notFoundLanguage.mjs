import assert from 'node:assert/strict'

const languages = {
  en: { trigger: 'Language', name: 'English', notFound: 'Page not found', hikes: '/en/hikes' },
  sv: {
    trigger: 'Språk',
    name: 'Svenska',
    notFound: 'Sidan kunde inte hittas',
    hikes: '/sv/vandringar',
  },
  cs: { trigger: 'Jazyk', name: 'Čeština', notFound: 'Stránka nebyla nalezena', hikes: '/cs/hiky' },
}
const switches = [
  ['en', 'sv'],
  ['sv', 'cs'],
  ['cs', 'en'],
]

export async function checkNotFoundLanguage(browser, origin) {
  const page = await browser.newPage({ locale: 'en', ignoreHTTPSErrors: true })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(15000)

  async function switchLanguage(from, to) {
    await page.waitForFunction(() => Boolean(window.next?.router))
    await page.getByRole('button', { name: languages[from].trigger, exact: true }).press('Enter')
    await page.getByRole('menuitem', { name: languages[to].name, exact: true }).click()
  }

  async function expectNotFound(locale) {
    await page.getByRole('heading', { level: 1, name: languages[locale].notFound }).waitFor()
  }

  function waitForNotFoundDocument(locale) {
    return page.waitForResponse(
      (response) =>
        response.request().isNavigationRequest() && response.url() === `${origin}/${locale}/404`,
    )
  }

  try {
    for (const pathname of [
      '/en/kv103-missing/page',
      '/en/hikes/kv103-missing',
      '/brand/kv103-missing',
    ]) {
      const response = await page.goto(origin + pathname, { waitUntil: 'domcontentloaded' })
      assert.equal(response.status(), 404, pathname)
      await expectNotFound('en')
      for (const [from, to] of switches) {
        const [target] = await Promise.all([waitForNotFoundDocument(to), switchLanguage(from, to)])
        assert.equal(target.status(), 404)
        await expectNotFound(to)
      }
      await page.locator('main a[href="/en"]').click()
      await page.waitForURL(origin + '/en')
      await page.locator('main h1').waitFor()
      assert.notEqual(await page.locator('main h1').textContent(), languages.en.notFound)
    }

    await page.goto(`${origin}/en/404`, { waitUntil: 'domcontentloaded' })
    await expectNotFound('en')
    await page.waitForFunction(() => Boolean(window.next?.router))
    const [target] = await Promise.all([waitForNotFoundDocument('cs'), page.keyboard.press('l')])
    assert.equal(target.status(), 404)
    await expectNotFound('cs')

    await page.goto(origin + languages.en.hikes, { waitUntil: 'domcontentloaded' })
    for (const [from, to] of switches) {
      await switchLanguage(from, to)
      await page.waitForURL(origin + languages[to].hikes)
      await page.waitForFunction((locale) => document.documentElement.lang === locale, to)
    }
    assert.deepEqual(errors, [], 'Browser errors while switching languages')
    console.log('Verified language switching on 404 and valid pages in English, Swedish and Czech')
  } finally {
    await page.close()
  }
}
