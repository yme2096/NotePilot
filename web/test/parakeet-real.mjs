import { chromium } from 'playwright'
import { wordErrorRate } from '../src/quality-metrics.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const browser=await chromium.launch({args:['--no-sandbox']})
const context=await browser.newContext()
if(process.env.PARAKEET_MODEL_MIRROR) await context.route('https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx/**',route=>route.fulfill({status:307,headers:{location:process.env.PARAKEET_MODEL_MIRROR+'/'+new URL(route.request().url()).pathname.split('/').pop(),'access-control-allow-origin':'*'}}))
const page=await context.newPage()
try {
 await page.goto(process.env.NOTEPILOT_ORIGIN??'http://127.0.0.1:5173')
 // Manifest: [{audio,reference,expectReview?}] or [{audio,utterances:[{start,end,text}]}].
 // Private recordings are supplied externally; do not add them to Git.
 for(const fixture of JSON.parse(await readFile(process.argv[2],'utf8'))){
  await page.getByRole('button',{name:'New session',exact:true}).first().click()
  await page.getByRole('button',{name:'Upload media',exact:true}).click()
  await page.getByLabel('Speech model').selectOption('parakeet')
  const t=Date.now()
  await page.locator('input[type=file]').setInputFiles(fixture.audio)
  await page.getByText(/^(Transcript ready\.|Transcript needs review:|Transcription failed:)/).waitFor({timeout:1800000})
  const status=await page.getByRole('status').first().innerText()
  const segments=await page.locator('.segment').evaluateAll(rows=>rows.map(row=>({time:row.querySelector('button')?.textContent?.trim(),text:row.querySelector('textarea')?.value??''})))
  const scores={}
  if(fixture.utterances) for(const limit of [1800,3600]){
   const ref=fixture.utterances.filter(x=>x.end<=limit)
   const cutoff=ref.at(-1).end
   const hyp=segments.filter(x=>x.time.split(':').reduce((s,v)=>s*60+Number(v),0)<cutoff).map(x=>x.text).join(' ')
   scores[limit/60]=wordErrorRate(ref.map(x=>x.text).join(' '),hyp)
  }
  else if(fixture.reference)scores.clip=wordErrorRate(fixture.reference,segments.map(x=>x.text).join(' '))
  console.log(JSON.stringify({status,segments:segments.length,scores,seconds:(Date.now()-t)/1000}))
  if(fixture.expectReview){assert.match(status,/needs review|failed/);await page.locator('audio').waitFor();await page.getByRole('button',{name:'Notes',exact:true}).click();assert.ok(await page.getByRole('button',{name:'Generate AI notes (local)'}).isDisabled())}
  else {assert.equal(status,'Transcript ready.');for(const score of Object.values(scores))assert.ok(score<=.15,'English WER exceeds 15%')}
 }
}finally{await browser.close()}
