/* global window, requestAnimationFrame, cancelAnimationFrame */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const href = new URL(process.argv[2])
const evidence = process.argv[3]
const baseline = process.argv.includes('--baseline')
const names = ['All stages', 'Select stages']
const browser = await chromium.launch()

async function protectFixture(context) {
  await context.route('**/api/admin/backend/**', (route) =>
    ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())
      ? route.continue()
      : route.abort(),
  )
}

async function editor(context) {
  const page = await context.newPage()
  await page.goto(href.href)
  const group = page.getByRole('radiogroup', { name: 'Route scope', exact: true })
  await group.waitFor({ timeout: 30000 })
  await group.scrollIntoViewIfNeeded()
  await group.getByRole('radio', { name: names[0], exact: true }).waitFor()
  return { page, group }
}

async function observe(group) {
  await group.evaluate((node) => {
    const options = [...node.querySelectorAll('input[type="radio"]')].map((input) => ({
      input,
      dot: input.closest('.MuiRadio-root')?.querySelector('[data-testid="RadioButtonCheckedIcon"]'),
    }))
    if (options.length !== 2 || options.some(({ dot }) => !dot)) {
      throw new Error('Expected the two MUI Route scope glyphs.')
    }
    const frames = []
    const scale = (dot) => new window.DOMMatrixReadOnly(window.getComputedStyle(dot).transform).m11
    let frame
    const sample = (time) => {
      frames.push({
        time,
        checked: options.map(({ input }) => input.checked),
        scales: options.map(({ dot }) => scale(dot)),
      })
      frame = requestAnimationFrame(sample)
    }
    frame = requestAnimationFrame(sample)
    window.readRadioFrames = () => {
      cancelAnimationFrame(frame)
      return frames
    }
  })
}

try {
  const auth = await browser.newContext()
  await protectFixture(auth)
  const sessionPage = await auth.newPage()
  await sessionPage.goto(href.href)
  const control = sessionPage.getByRole('radiogroup', { name: 'Route scope', exact: true })
  const password = sessionPage.locator('input[name=password]')
  await password.or(control).first().waitFor({ timeout: 30000 })
  if (await password.isVisible()) {
    assert.ok(process.env.ADMIN_RADIO_PASSWORD, 'Set ADMIN_RADIO_PASSWORD for this local fixture.')
    await password.fill(process.env.ADMIN_RADIO_PASSWORD)
    await sessionPage.locator('button[type=submit]').click()
  }
  await control.waitFor({ timeout: 30000 })
  const storageState = await auth.storageState()
  await auth.close()
  if (evidence) {
    await mkdir(evidence, { recursive: true })
  }
  for (const modality of ['mouse', 'touch', 'keyboard']) {
    const touch = modality === 'touch'
    const viewport = touch ? { width: 390, height: 844 } : { width: 1160, height: 900 }
    const context = await browser.newContext({
      storageState,
      viewport,
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'no-preference',
      ...(evidence && !baseline ? { recordVideo: { dir: evidence, size: viewport } } : {}),
    })
    await protectFixture(context)
    const { page, group } = await editor(context)
    const radios = names.map((name) => group.getByRole('radio', { name, exact: true }))
    const labels = radios.map((radio) => radio.locator('xpath=ancestor::label[1]'))
    async function selectLabel(choice) {
      if (touch) {
        await labels[choice].tap()
      } else {
        await labels[choice].click()
      }
    }

    // Clear any saved stage bounds and begin on Select stages, as in the owner reproduction.
    if (!(await radios[0].isChecked())) {
      await selectLabel(0)
    }
    await selectLabel(1)
    await page.waitForTimeout(225)
    assert.equal(await radios[0].isChecked(), false)
    assert.ok(await radios[1].isChecked())
    if (modality === 'keyboard') {
      await radios[1].focus()
    }
    await observe(group)
    await page.waitForTimeout(150)
    for (const [step, choice] of [0, 1, 0, 1, 0, 1].entries()) {
      if (modality === 'keyboard') {
        await page.keyboard.press(choice === 1 ? 'ArrowRight' : 'ArrowLeft')
        assert.ok(await radios[choice].evaluate((input) => input.matches(':focus-visible')))
      } else {
        await selectLabel(choice)
      }
      assert.ok(await radios[choice].isChecked())
      assert.equal(await radios[1 - choice].isChecked(), false)
      await page.waitForTimeout(step < 2 ? 675 : 250)
    }
    await page.waitForTimeout(300)
    const frames = await page.evaluate(() => window.readRadioFrames())
    const overlapping = frames.filter(({ scales }) => scales.every((scale) => scale > 0.02))
    const wrongGlyph = frames.filter(
      ({ checked, scales }) =>
        checked.filter(Boolean).length !== 1 ||
        scales.some((scale, index) => scale > 0.02 !== checked[index]),
    )
    assert.ok(frames.length > 30, 'Sample multiple display frames on both sides of each switch.')
    if (baseline) {
      assert.ok(overlapping.length > 0, modality + ' must reproduce the overlapping dots')
    } else {
      assert.equal(wrongGlyph.length, 0, modality + ' rendered a dot outside the selected option')
    }
    process.stdout.write(
      modality +
        ': ' +
        frames.length +
        ' frames, ' +
        overlapping.length +
        ' overlapping, ' +
        wrongGlyph.length +
        ' inconsistent\n',
    )
    if (evidence) {
      await writeFile(
        path.join(evidence, modality + '-frames.json'),
        JSON.stringify(frames, null, 2),
      )
    }
    const video = page.video()
    await context.close()
    if (evidence && video) {
      await video.saveAs(path.join(evidence, modality + '.webm'))
      await video.delete()
    }
  }
} finally {
  await browser.close()
}
