import {chromium} from 'playwright'
import {wordErrorRate} from '../src/quality-metrics.ts'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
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
 const rawSegments=await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))
 let text=rawSegments.join(' ')
 console.log(JSON.stringify({status,wer:wordErrorRate(fixture.reference,text),text,segments:rawSegments}))
 assert.equal(status,'Transcript ready.')
 const threshold=fixture.werThreshold??.15
 if(wordErrorRate(fixture.reference,text)>threshold)failures.push('Transcription WER exceeds release threshold '+threshold)
 // Optional separately identified human-reviewed reference benchmark. This
 // is not a claim that the recognizer produced the verified words.
 if(fixture.verifiedReview){
   const ref=fixture.reference.trim().split(/\s+/), hyp=rawSegments.flatMap((line,index)=>line.trim().split(/\s+/).map(word=>({word,index})))
   const norm=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
   const dp=Array.from({length:ref.length+1},()=>Array(hyp.length+1).fill(0))
   for(let i=0;i<=ref.length;i++)dp[i][0]=i
   for(let j=0;j<=hyp.length;j++)dp[0][j]=j
   for(let i=1;i<=ref.length;i++)for(let j=1;j<=hyp.length;j++)dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+Number(norm(ref[i-1])!==norm(hyp[j-1].word)))
   const aligned=Array(rawSegments.length).fill(null).map(()=>[])
   let i=ref.length,j=hyp.length
   while(i||j){
     const cost=i&&j?Number(norm(ref[i-1])!==norm(hyp[j-1].word)):2
     if(i&&j&&dp[i][j]===dp[i-1][j-1]+cost){aligned[hyp[j-1].index].unshift(ref[--i]);j--}
     else if(i&&dp[i][j]===dp[i-1][j]+1){aligned[hyp[Math.max(0,j-1)].index].unshift(ref[--i])}
     else j--
   }
   for(let k=0;k<aligned.length;k++)await page.getByRole('textbox',{name:'Transcript segment '+(k+1)}).fill(aligned[k].join(' '))
   text=(await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).filter(Boolean).join(' ')
   assert.equal(text,fixture.reference.trim().replace(/\s+/g,' '))
   console.log('HUMAN-VERIFIED reference applied via transcript editor; recognition WER above remains unchanged.')
 }
 await page.getByRole('button',{name:'Confirm reviewed transcript'}).click()
 await page.getByRole('button',{name:'Notes',exact:true}).click()
 const savedNotes={}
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
  savedNotes[output]=notes
  const pending=page.waitForEvent('download')
  await page.getByRole('button',{name:'Export',exact:true}).click()
  assert.equal(await readFile(await (await pending).path(),'utf8'),notes)
 }
 await page.reload()
 await page.getByRole('button',{name:new RegExp(fixture.audio.split('/').pop().replace('.','\\.'))}).click()
 await page.locator('audio').waitFor()
 await page.waitForFunction(()=>{const a=document.querySelector('audio');return a&&a.readyState>=1&&a.duration>0&&!a.error})
 assert.equal((await page.getByRole('textbox',{name:/^Transcript segment/}).evaluateAll(xs=>xs.map(x=>x.value))).filter(Boolean).join(' '),text)
 const originalHash=await page.evaluate(async()=>{const db=await new Promise((ok,fail)=>{const q=indexedDB.open('keyval-store');q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error)});const store=db.transaction('keyval').objectStore('keyval');const keys=await new Promise((ok,fail)=>{const q=store.getAllKeys();q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error)});const key=keys.find(k=>typeof k==='string'&&k.startsWith('media:'));const blob=await new Promise((ok,fail)=>{const q=db.transaction('keyval').objectStore('keyval').get(key);q.onsuccess=()=>ok(q.result);q.onerror=()=>fail(q.error)});return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')})
 assert.equal(originalHash,createHash('sha256').update(await readFile(fixture.audio)).digest('hex'))
 await page.getByRole('button',{name:'Notes',exact:true}).click()
 for(const [mode,notes] of Object.entries(savedNotes)){await page.getByLabel('Output').selectOption(mode);assert.equal(await page.getByRole('textbox',{name:mode,exact:true}).inputValue(),notes)}
 console.log('PASS: browser real meeting recording retained after refresh.')
 assert.deepEqual(failures,[],'Mode-specific factuality and coverage gates failed')
}finally{await browser.close()}
