import {chromium} from 'playwright'
import {wordErrorRate} from '../src/quality-metrics.ts'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser=await chromium.launch({args:['--no-sandbox']})
const context=await browser.newContext()
if(process.env.PARAKEET_MODEL_MIRROR)await context.route('https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx/**',route=>route.fulfill({status:307,headers:{location:process.env.PARAKEET_MODEL_MIRROR+'/'+new URL(route.request().url()).pathname.split('/').pop(),'access-control-allow-origin':'*'}}))
const page=await context.newPage()
page.on('dialog',dialog=>dialog.accept())
try{
 const fixture=JSON.parse(await readFile(process.argv[2],'utf8'))
 const failures=[]
 assert.ok(fixture.required && fixture.forbidden,'Supply manually verified mode-specific topic and fabrication checks.')
 await page.goto(process.env.NOTEPILOT_ORIGIN??'http://127.0.0.1:5173')
 await page.getByRole('button',{name:'New session',exact:true}).first().click()
 await page.getByRole('button',{name:'Upload media',exact:true}).click()
 await page.getByLabel('AI processing').selectOption('machine')
 await page.getByLabel('Companion session token').fill(process.env.NOTEPILOT_COMPANION_TOKEN)
 await page.locator('input[type=file]').setInputFiles(fixture.audio)
 await page.getByText(/^(Transcript ready\.|Transcript needs review:|Transcription failed:)/).waitFor({timeout:300000})
 const status=await page.getByRole('status').first().innerText()
 const text=(await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).join(' ')
 console.log(JSON.stringify({status,wer:wordErrorRate(fixture.reference,text),text}))
 assert.equal(status,'Transcript ready.')
 assert.ok(wordErrorRate(fixture.reference,text)<=.2,'meeting WER gate')
 await page.getByRole('button',{name:'Confirm reviewed transcript'}).click()
 await page.getByRole('button',{name:'Notes',exact:true}).click()
 for(const output of ['Detailed notes','Quick summary','Minutes of meeting']){
  await page.getByLabel('Output').selectOption(output)
  await page.getByRole('button',{name:'Generate AI notes (local 7B)'}).click()
  await page.getByText(/^(Local AI draft ready|AI failed:)/).waitFor({timeout:900000})
  const status=await page.getByRole('status').first().innerText()
  const notes=await page.getByRole('textbox',{name:output,exact:true}).inputValue()
  console.log(JSON.stringify({output,status,notes}))
  if(!notes.trim() || !/^Local AI draft ready/.test(status)){failures.push(output+': no usable model output');continue}
  for(const pattern of fixture.required[output]??[])if(!new RegExp(pattern,'i').test(notes))failures.push(output+': omitted '+pattern)
  for(const pattern of fixture.forbidden[output]??[])if(new RegExp(pattern,'i').test(notes))failures.push(output+': introduced '+pattern)
  const pending=page.waitForEvent('download')
  await page.getByRole('button',{name:'Export',exact:true}).click()
  assert.equal(await readFile(await (await pending).path(),'utf8'),notes)
 }
 await page.reload()
 await page.getByRole('button',{name:new RegExp(fixture.audio.split('/').pop().replace('.','\\.'))}).click()
 await page.locator('audio').waitFor()
 assert.equal((await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).join(' '),text)
 console.log('PASS: browser real meeting recording retained after refresh.')
 assert.deepEqual(failures,[],'Mode-specific factuality and coverage gates failed')
}finally{await browser.close()}
