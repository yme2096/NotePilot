// Browser contract test using public speech and intercepted provider responses.
// This is NOT an AI quality test; real provider quality remains a release gate.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']})
const context=await browser.newContext({acceptDownloads:true})
let requests=0,deny=false,quota=false
await context.route('https://api.groq.com/**',async route=>{
 const request=route.request()
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST,OPTIONS'}
 if(request.method()==='OPTIONS')return route.fulfill({status:204,headers})
 requests++
 assert.equal(request.headers().authorization,'Bearer test-not-a-real-key')
 if(quota)return route.fulfill({status:429,headers,json:{error:'simulated quota'}})
 const json=request.url().endsWith('/audio/transcriptions')
  ? {segments:[{start:0,end:8,text:'And so my fellow Americans ask not what your country can do for you ask what you can do for your country.'}]}
  : {choices:[{finish_reason:'stop',message:{content:'# Civic responsibility\nAmericans are called to serve their country rather than ask what it can do for them. [00:00:00]'}}]}
 await route.fulfill({status:200,headers,json})
})
const page=await context.newPage()
page.on('dialog',dialog=>deny?dialog.dismiss():dialog.accept())
try{
 await page.goto(process.env.NOTEPILOT_ORIGIN??'http://localhost:8080')
 await page.getByRole('button',{name:'New session',exact:true}).first().click()
 await page.getByRole('button',{name:'Upload media',exact:true}).click()
 await page.getByLabel('AI processing').selectOption('groq')
 await page.getByLabel('Groq API key (session only)').fill('test-not-a-real-key')
 await page.getByRole('checkbox',{name:'I use Groq Free, without paid billing.'}).check()
 deny=true
 await page.locator('input[type=file]').setInputFiles(process.env.SPEECH_FIXTURE??'/tmp/notepilot-test.wav')
 await page.getByText(/^Cloud transcription not authorized/).waitFor()
 assert.equal(requests,0)
 await page.locator('audio').waitFor()
 deny=false
 await page.getByRole('button',{name:'Retry transcription'}).click()
 await page.getByText('Transcript ready.',{exact:true}).waitFor({timeout:30000})
 assert.equal(requests,1)
 const transcript=await page.getByRole('textbox',{name:'Transcript segment 1'}).inputValue()
 assert.match(transcript,/country/)
 await page.getByRole('button',{name:'Confirm reviewed transcript'}).click()
 await page.getByRole('button',{name:'Notes',exact:true}).click()
 await page.getByRole('button',{name:'Generate AI notes (Groq)'}).click()
 await page.getByText(/^Groq AI draft ready/).waitFor({timeout:30000})
 assert.equal(requests,2)
 const notes=await page.getByRole('textbox',{name:'Detailed notes'}).inputValue()
 assert.match(notes,/Civic responsibility/)
 const download=page.waitForEvent('download')
 await page.getByRole('button',{name:'Export',exact:true}).click()
 assert.equal(await readFile(await (await download).path(),'utf8'),notes)
 quota=true
 await page.getByRole('button',{name:'Retry transcription'}).click()
 await page.getByText(/^Transcription failed: Free-plan quota limit reached/).waitFor()
 assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),notes)
 await page.reload()
 await page.getByRole('button',{name:/notepilot-test.wav/}).click()
 assert.equal(await page.getByLabel('AI processing').inputValue(),'local')
 assert.equal(await page.getByRole('textbox',{name:'Transcript segment 1'}).inputValue(),transcript)
 await page.locator('audio').waitFor()
 await page.getByRole('button',{name:'Notes',exact:true}).click()
 assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),notes)
 console.log('PASS: mocked API browser workflow — consent, saved audio, transcript, AI notes, exact Markdown export, failed retry, persistence and key reset.')
}finally{await browser.close()}
