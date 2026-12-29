import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({serviceWorkers:'block'})
// Optional local mirror of exactly the pinned model files for offline QA.
if(process.env.PARAKEET_MODEL_MIRROR) await page.context().route('https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx/**',route=>route.fulfill({status:307,headers:{location:process.env.PARAKEET_MODEL_MIRROR+'/'+new URL(route.request().url()).pathname.split('/').pop(),'access-control-allow-origin':'*'}}))
page.setDefaultTimeout(20000)
// This static-build browser suite mocks identity only; real sessions/authorization
// are checked against Spring Boot and PostgreSQL in api-smoke.mjs.
await page.route('**/api/v1/account',route=>route.fulfill({status:200,json:{email:'browser-contract@example.test'}}))
page.on('dialog',dialog=>dialog.accept())
const button = name => page.getByRole('button',{name,exact:true}).first()
const status = page.getByRole('status')
const title = 'Release test'
const fixture = [
  'We approved Option Blue for the launch.',
  'Mira will send the report by Friday.',
  'The next meeting is on Monday.'
]
async function newSession(input) {
  await button('New session').click()
  await button(input).click()
}

try {
  await page.goto('http://127.0.0.1:5173/')
  await newSession('Upload media')
  const upload = page.locator('input[type=file]')
  await upload.setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.from('not a recording')})
  await status.filter({hasText:'could not decode this audio track'}).waitFor()
  await page.locator('audio').waitFor() // the invalid original is retained for manual recovery
  await newSession('Upload media')
  await upload.evaluate(input => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(100*1024*1024+1)],'oversize.wav',{type:'audio/wav'}))
    input.files = transfer.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await status.filter({hasText:'100 MB'}).waitFor()
  console.log('PASS: invalid audio retained for recovery and oversized audio rejected.')
  await newSession('Upload media')
  // This suite checks the OPTIONAL legacy local-model recovery path.
  // The primary interview demo defaults to Groq Free and requires no model download.
  await page.getByLabel('AI processing').selectOption('local')

  const model = /^https:\/\/huggingface\.co\//
  const failModel = route => route.abort()
  await page.route(model, failModel)
  await upload.setInputFiles(process.argv[2])
  const retry = button('Retry transcription')
  await retry.waitFor()
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent.trim()==='Retry transcription')?.disabled)
  assert.doesNotMatch(await status.innerText(),/Transcript ready/)
  await page.unroute(model, failModel)

  let resume
  const blocked = new Promise(resolve => { resume = resolve })
  const slowModel = async route => { await blocked; await route.abort().catch(()=>{}) }
  await page.route(model, slowModel)
  await retry.click()
  await button('Cancel').click()
  await status.filter({hasText:'Processing cancelled'}).waitFor()
  resume()
  await page.unroute(model, slowModel)
  let releaseReload
  const waitReload = new Promise(resolve => { releaseReload = resolve })
  const stallDuringReload = async route => { await waitReload; await route.abort().catch(()=>{}) }
  await page.route(model,stallDuringReload)
  await retry.click()
  await button('Cancel').waitFor()
  await page.reload()
  releaseReload()
  await page.unroute(model,stallDuringReload)
  await page.getByRole('button',{name:/notepilot-release-test\.wav/}).click()
  // Cloud recovery uses a controlled transcript response: this test asserts
  // persistence and recovery, never acoustic word accuracy (real Groq runs separately).
  await page.getByLabel('AI processing').selectOption('groq')
  const recovered='The sample recording is preserved when an interrupted transcription is retried and the recovered transcript remains available after refreshing the application.'
  await page.route('**/api/v1/ai/transcribe',route=>route.fulfill({status:200,json:{segments:[{start:0,end:10,text:recovered}]}}))
  await retry.click()
  await status.filter({hasText:'Transcript ready.'}).waitFor({timeout:60000})
  assert.equal(await page.getByRole('textbox',{name:'Transcript segment 1'}).inputValue(),recovered)
  console.log('PASS: model failure, cancellation, refresh during retry and recovery from the original saved audio.')

  await newSession('Paste transcript')
  await page.getByRole('textbox',{name:'Transcript',exact:true}).fill(fixture.join('\n'))
  await button('Create session').click()
  await page.getByLabel('Session name').fill(title)
  await button('Notes').click()
  for (const output of ['Detailed notes','Quick summary','Detailed summary','Minutes of meeting']) {
    await page.getByLabel('Output').selectOption(output)
    await button('Generate source excerpts').click()
    await button('Edit notes').click()
    const notes = await page.getByRole('textbox',{name:output,exact:true}).inputValue()
    for (const fact of fixture) assert.ok(notes.includes(fact),output + ' omitted: ' + fact)
  }
  console.log('PASS: extractive notes, both summaries and meeting minutes retain the source facts.')

  for (const [format, extension] of [['Markdown','md'],['TXT','txt'],['JSON','json'],['SRT','srt'],['VTT','vtt'],['PDF','pdf'],['DOCX','docx']]) {
    await page.getByLabel('Export format').selectOption(format)
    const pending = page.waitForEvent('download')
    await button('Export').click()
    const download = await pending
    assert.ok(download.suggestedFilename().endsWith('.'+extension))
    const bytes = await readFile(await download.path())
    assert.ok(bytes.length > 20)
    if (format==='PDF') assert.equal(bytes.subarray(0,4).toString(),'%PDF')
    if (format==='DOCX') assert.equal(bytes.subarray(0,2).toString(),'PK')
    if (format==='JSON') assert.equal(JSON.parse(bytes).title,title)
  }
  console.log('PASS: all seven export formats download with nonempty content.')

  await page.reload()
  await page.getByRole('button',{name:new RegExp(title)}).click()
  for (const [index,fact] of fixture.entries())
    assert.equal(await page.getByLabel('Transcript segment '+(index+1)).inputValue(),fact)
  console.log('PASS: transcript survives a browser refresh.')

  await button('Notes').click()
  await page.getByLabel('Output').selectOption('Minutes of meeting')
  await page.getByLabel('AI processing').selectOption('local')
  assert.equal(await button('Generate AI notes (local)').isEnabled(),true)
  await button('Edit notes').click()
  const minutes = await page.getByRole('textbox',{name:'Minutes of meeting',exact:true}).inputValue()
  for (const fact of fixture) assert.ok(minutes.includes(fact))
  console.log('PASS: saved extractive meeting minutes remain source-backed after refresh; AI is separately invoked.')
} catch (error) {
  console.error(await page.locator('body').innerText())
  throw error
} finally {
  await browser.close()
}


