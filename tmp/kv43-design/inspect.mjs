import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const browser = await chromium.launch()
try {
  for (const [width, height] of [[2048,1152],[1352,878]]) {
    const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', r => {if(r.status()>=400) errors.push(r.status()+' '+r.url())})
    page.on('request', r => requests.push([r.method(),r.url()]))
    await page.goto('http://127.0.0.1:8743/', {waitUntil:'networkidle'})
    await page.evaluate(() => document.fonts.ready)
    const panel = label => page.getByRole('region',{name:label,exact:true})
    const identity = await panel('Hike identity').boundingBox()
    const timeline = await panel('Timeline').boundingBox()
    assert(identity && timeline && identity.y===timeline.y && identity.x+identity.width<timeline.x)
    const fit = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    assert(fit)
    assert(await page.locator('img').evaluateAll(flags=>flags.length===2 && flags.every(f=>f.complete && f.naturalWidth>0)))
    const saved = await page.getByText('Saved',{exact:true}).boundingBox()
    assert(saved && saved.y+saved.height<height)
    await page.screenshot({path:fileURLToPath(new URL('./general-'+width+'x'+height+'.png',import.meta.url))})
    for(const language of ['Swedish','Czech']){
      const button = page.getByRole('button',{name:language+' title'})
      await button.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('dialog',{name:language+' title'}).waitFor()
      assert.equal(await page.getByRole('dialog').getByRole('textbox').inputValue(),'Kungsleden 2027')
      await page.keyboard.press('Escape')
      await page.waitForFunction(()=>!document.querySelector('[role=dialog]'))
      assert(await button.evaluate(b=>document.activeElement===b))
    }
    const combo = page.getByRole('combobox')
    await combo.click()
    await page.getByRole('option',{name:'Kungsleden'}).click()
    const accordion=page.getByRole('button',{name:'General',exact:true})
    await accordion.click()
    assert.equal(await accordion.getAttribute('aria-expanded'),'false')
    await accordion.click()
    await panel('Timeline').waitFor()
    assert.deepEqual(errors,[])
    assert(requests.every(([m,url])=>m==='GET' && url.startsWith('http://127.0.0.1:8743/') && !url.includes('/api/')))
    console.log(JSON.stringify({width,height,identity,timeline,saved,fit,errors,requests:requests.length}))
    await page.close()
  }
} finally { await browser.close() }
