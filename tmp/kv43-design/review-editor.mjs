import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root=fileURLToPath(new URL('.',import.meta.url))
const url='http://127.0.0.1:8743'
const sections=['general','route','geography','article','cards','tracking','overnights','stages','photos','achievements']
const browser=await chromium.launch()
try {
for(const [width,height] of [[2048,1152],[1352,878]]){
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'})
 const issues=[]
 page.on('pageerror',err=>issues.push(err.message))
 page.on('response',res=>{if(res.status()>=400)issues.push(res.status()+' '+res.url())})
 page.on('request',req=>{if(!req.url().startsWith(url+'/')||req.method()!=='GET'||req.url().includes('/api/')) issues.push(req.method()+' '+req.url())})
 await page.goto(url,{waitUntil:'networkidle'})
 await page.evaluate(()=>document.fonts.ready)
 const original=await readFile(path.join(root,'general-'+width+'x'+height+'.png'))
 const actual=await page.screenshot({path:path.join(root,'review','approved-'+width+'.png')})
 console.log('Original screenshot identical',width,original.equals(actual))
 assert(original.equals(actual))
 await page.goto(url+'/expedition/',{waitUntil:'networkidle'})
 const index=page.getByRole('navigation',{name:'Sections'})
 assert.equal(await index.getByRole('link').count(),10)
 for(const id of sections){
   await index.locator('a[href="#'+id+'"]').click()
   const section=page.locator('#'+id)
   await section.locator('.MuiAccordionSummary-root[aria-expanded=true]').waitFor()
   await page.waitForFunction(id=>document.activeElement?.closest('[data-admin-section]')?.id===id,id)
   await page.evaluate(async () => { await Promise.allSettled(document.getAnimations().map(a=>a.finished)); await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))) })
   await page.evaluate(()=>document.fonts.ready)
   await page.mouse.move(0,0)
   assert(await section.locator('[data-persistence=saved]').isVisible())
   const metrics=await section.evaluate(el=>({
    width:el.clientWidth,scrollWidth:document.documentElement.scrollWidth,
    bottom:Math.round(el.getBoundingClientRect().bottom), save:Math.round(el.querySelector('[data-persistence]').getBoundingClientRect().bottom),
    overflow:[...el.querySelectorAll('section,table,.MuiTableContainer-root')].filter(s=>s.clientWidth && s.scrollWidth>s.clientWidth+1).map(s=>s.tagName+' '+s.getAttribute('aria-label'))
   }))
   assert(metrics.save<=height,JSON.stringify(metrics))
   assert.equal(metrics.scrollWidth,width)
   assert.deepEqual(metrics.overflow,[])
   assert(await section.locator('img').evaluateAll(imgs=>imgs.every(x=>x.complete&&x.naturalWidth)))
   await page.screenshot({path:path.join(root,'review',id+'-'+width+'.png')})
   console.log(width,id,metrics.bottom,metrics.save)
 }
 const show=async id=>{await index.locator('a[href="#'+id+'"]').click();const s=page.locator('#'+id);await s.locator('.MuiAccordionSummary-root[aria-expanded=true]').waitFor();return s}
 let s=await show('route')
 await s.getByRole('button',{name:'Correct Distance'}).click()
 await s.getByRole('textbox',{name:'Distance',exact:true}).fill('281 km')
 assert(await s.locator('[data-persistence=unsaved]').isVisible())
 await s.getByRole('button',{name:'Use source value'}).click()
 await s.locator('[data-persistence=saved]').waitFor()
 s=await show('geography')
 const flag=s.getByRole('button',{name:'Swedish · Geographic label'})
 await flag.focus();await page.keyboard.press('Enter')
 await page.getByRole('dialog',{name:'Swedish · Geographic label'}).waitFor()
 await page.keyboard.press('Escape')
 assert(await flag.evaluate(el=>el===document.activeElement))
 s=await show('article')
 await s.getByRole('tab',{name:'Preview'}).click()
 await s.getByRole('heading',{name:'Leaving Tiveden'}).waitFor()
 await s.getByRole('button',{name:'Czech · Article body'}).click()
 assert.equal(await page.getByRole('dialog').getByRole('textbox').count(),2)
 await page.keyboard.press('Escape')
 s=await show('cards')
 await s.getByRole('button',{name:/GPX collection/}).click()
 assert.match(await s.getByRole('textbox').inputValue(),/stage-files/)
 s=await show('tracking')
 await s.getByRole('button',{name:'Preview import'}).click()
 await page.getByRole('button',{name:'KML',exact:true}).click()
 await page.getByText('mapshare-10-13-sep.kml',{exact:true}).waitFor()
 await page.keyboard.press('Escape')
 s=await show('overnights')
 await s.getByRole('button',{name:'Review detection'}).click()
 await page.getByRole('button',{name:'Use this match'}).click()
 await s.getByText(/Matched in preview/).waitFor()
 s=await show('stages')
 await s.getByRole('button',{name:'Stage 12',exact:true}).click()
 await s.getByText('Automatic at finish',{exact:true}).waitFor()
 s=await show('photos')
 await s.getByRole('button',{name:'Select photo · Svartå'}).click()
 assert.match(await s.getByRole('textbox',{name:'Caption',exact:true}).inputValue(),/Svartå/)
 await s.getByRole('button',{name:'View full photo · Tiveden'}).click()
 await page.getByRole('dialog').waitFor()
 await page.keyboard.press('Escape')
 s=await show('achievements')
 await s.getByRole('button',{name:/First tent night/}).click()
 assert.equal(await s.getByRole('textbox',{name:'Title',exact:true}).inputValue(),'First tent night')
 await page.reload({waitUntil:'networkidle'})
 await page.locator('#achievements .MuiAccordionSummary-root[aria-expanded=true]').waitFor()
 assert.deepEqual(issues,[])
 console.log('Interactions passed',width)
 await page.close()
}
}finally{await browser.close()}
