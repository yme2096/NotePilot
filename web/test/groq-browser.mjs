// Full browser contract test with the actual Spring Boot account and storage.
// Provider responses are intercepted; NEVER treat this as real Groq quality evidence.
import {chromium} from 'playwright'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']})
const context=await browser.newContext({acceptDownloads:true})
const page=await context.newPage()
let speechCalls=0,noteCalls=0,deny=false,quota=false
page.on('dialog',dialog=>deny?dialog.dismiss():dialog.accept())
await context.route('**/api/v1/ai/transcribe',async route=>{
  speechCalls++
  const request=route.request()
  assert.equal(request.method(),'POST')
  assert.equal(request.headers()['x-ai-consent'],'true')
  assert.ok(request.postDataBuffer()?.length>44,'WAV body missing')
  if(quota)return route.fulfill({status:429,json:{message:'simulated quota'}})
  await route.fulfill({status:200,json:{
    segments:[{start:0,end:8,text:'And so my fellow Americans ask not what your country can do for you ask what you can do for your country.'}]
  }})
})
await context.route('**/api/v1/ai/notes',async route=>{
  noteCalls++
  const request=route.request()
  assert.equal(request.headers()['x-ai-consent'],'true')
  const body=request.postDataJSON()
  assert.equal(body.mode,'Detailed notes')
  assert.match(body.text,/Americans/)
  await route.fulfill({status:200,json:{choices:[{finish_reason:'stop',message:{content:
    'Content type: presentation\n\n# Civic responsibility\nFellow Americans are asked to serve their country rather than ask what their country can do for them. [00:00:00]'
  }}]}})
})

try {
  await page.goto(process.env.NOTEPILOT_ORIGIN??'http://localhost:8080')
  await page.getByRole('button',{name:'Register',exact:true}).click()
  await page.getByLabel('Email').fill('notepilot-qa-'+Date.now()+'@example.com')
  await page.getByLabel('Password').fill('QA-demo-strong-secret-12345')
  await page.getByRole('button',{name:'Create account'}).click()
  await page.getByRole('button',{name:'New session',exact:true}).first().waitFor({timeout:30000})
  await page.getByRole('button',{name:'Account',exact:true}).click()
  await page.getByRole('button',{name:'Sign out'}).waitFor({timeout:30000})
  console.log('PASS: real Spring Boot registration and cookie account session.')
  await page.getByRole('button',{name:'New session',exact:true}).first().click()
  await page.getByRole('button',{name:'Upload media',exact:true}).click()
  assert.equal(await page.getByLabel('AI processing').inputValue(),'groq')
  assert.equal(await page.getByLabel('Groq API key (session only)').count(),0)
  deny=true
  await page.locator('input[type=file]').setInputFiles(process.env.SPEECH_FIXTURE??'/tmp/notepilot-test.wav')
  await page.getByText(/^Cloud transcription not authorized/).waitFor()
  assert.equal(speechCalls,0)
  await page.locator('audio').waitFor()
  deny=false
  await page.getByRole('button',{name:'Retry transcription'}).click()
  await page.getByText('Transcript ready.',{exact:true}).waitFor({timeout:60000})
  assert.equal(speechCalls,1)
  const original=await page.getByRole('textbox',{name:'Transcript segment 1'}).inputValue()
  assert.match(original,/country/)
  await page.getByRole('button',{name:'Confirm reviewed transcript'}).click()
  await page.getByRole('button',{name:'Notes',exact:true}).click()
  await page.getByRole('button',{name:'Generate AI notes (Groq)'}).click()
  await page.getByText(/^Groq AI draft ready/).waitFor({timeout:45000})
  assert.equal(noteCalls,1)
  await page.getByRole('button',{name:'Edit notes',exact:true}).click()
  const notes=await page.getByRole('textbox',{name:'Detailed notes'}).inputValue()
  assert.match(notes,/Civic responsibility/)
  const pending=page.waitForEvent('download')
  await page.getByRole('button',{name:'Export',exact:true}).click()
  const downloaded=await pending
  assert.equal(await readFile(await downloaded.path(),'utf8'),notes)
  await page.getByRole('button',{name:'Save to cloud'}).click()
  await page.getByText('Cloud copy saved.').waitFor()
  quota=true
  await page.getByRole('button',{name:'Retry transcription'}).click()
  await page.getByText(/^Transcription failed: Groq Free quota/).waitFor()
  assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),notes)
  await page.reload()
  await page.getByRole('button',{name:/notepilot-test.wav/}).click()
  assert.equal(await page.getByRole('textbox',{name:'Transcript segment 1'}).inputValue(),original)
  await page.getByRole('button',{name:'Notes',exact:true}).click()
  await page.getByRole('button',{name:'Edit notes',exact:true}).click()
  assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),notes)
  await page.getByRole('button',{name:'Account',exact:true}).click()
  await page.getByRole('button',{name:'Load cloud sessions'}).click()
  await page.getByText('Cloud sessions loaded.').waitFor()
  await page.getByRole('button',{name:'Open local copy'}).first().click()
  await page.getByRole('button',{name:'Notes',exact:true}).click()
  await page.getByRole('button',{name:'Edit notes',exact:true}).click()
  assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),notes)
  console.log('PASS: mocked cloud contract — consent, registration, audio, transcript, grounded AI draft, save, refresh, history, export and quota preservation.')
} finally {await browser.close()}
