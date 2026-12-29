import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {wordErrorRate} from '../src/quality-metrics.ts'
const browser=await chromium.launch({args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+process.argv[2]+'%noloop']})
const context=await browser.newContext({permissions:['microphone']})
if(process.env.PARAKEET_MODEL_MIRROR)await context.route('https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx/**',route=>route.fulfill({status:307,headers:{location:process.env.PARAKEET_MODEL_MIRROR+'/'+new URL(route.request().url()).pathname.split('/').pop(),'access-control-allow-origin':'*'}}))
const page=await context.newPage()
try{
 await page.goto(process.env.NOTEPILOT_ORIGIN??'http://127.0.0.1:5173')
 await page.getByRole('button',{name:'New session',exact:true}).first().click()
 await page.getByRole('button',{name:'Microphone',exact:true}).click()
 await page.getByRole('checkbox',{name:'I have permission to record this session.'}).check()
 await page.getByRole('button',{name:'Start recording'}).click()
 await page.getByRole('button',{name:'Stop',exact:true}).waitFor()
 // Real public speech is fed through Chromium's virtual microphone and
 // MediaRecorder, not directly through the transcription upload endpoint.
 await page.waitForTimeout(Number(process.env.RECORD_MS??13500))
 await page.getByRole('button',{name:'Stop',exact:true}).click()
 await page.getByText(/^(Transcript ready\.|Transcript needs review:|Transcription failed:)/).waitFor({timeout:300000})
 const status=await page.getByRole('status').first().innerText()
 const text=(await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).join(' ')
 const wer=wordErrorRate(process.argv[3],text)
 console.log(JSON.stringify({status,text,wer}))
 assert.equal(status,'Transcript ready.')
 assert.ok(wer<=.15,'Microphone recording WER gate')
 await page.reload()
 await page.getByRole('button',{name:/Microphone recording/}).click()
 await page.locator('audio').waitFor()
 assert.equal((await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).join(' '),text)
 console.log('PASS: virtual microphone real-speech capture, transcript and original audio persisted.')
}finally{await browser.close()}
