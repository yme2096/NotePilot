// Controlled, original speech fixtures (offline TTS) and actual Groq inference.
// No provider responses are intercepted. Additional real AMI human audio is tested separately.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import { chromium } from 'playwright'
import {setTimeout as wait} from 'node:timers/promises'

const origin=process.env.NOTEPILOT_ORIGIN??'http://localhost:8080'
const dir='/tmp/notepilot-adaptive-qa'
await mkdir(dir,{recursive:true})
const fixtures=[
 {id:'Git_Tutorial',type:'technical tutorial',voice:'en-us',text:'In this tutorial, open the terminal. Type git status and press Enter. If the changes are ready, type git add followed by the file name. Then type git commit with a message.',required:[/git status/i,/git add/i,/git commit/i],absent:[/git push|git clone|github login|git commit\s+-m|<file[- ]name>/i]},
 {id:'Project_Presentation',type:'presentation',voice:'en-us',text:'Welcome to our project presentation. Campus Library is a web application for finding books. Our team built search and borrowing history. In the pilot, thirty students used the application. The next goal is to improve search.',required:[/Campus Library/i,/search/i,/borrowing history/i,/30|thirty/i],absent:[/machine learning|paid subscription|implemented recommendations/i]},
 {id:'Java_Lecture',type:'lecture',voice:'en-us',text:'Today we will learn about Java. Java source code is compiled into bytecode. The Java Virtual Machine executes bytecode. The just in time compiler compiles frequently used code into machine code. The garbage collector reclaims memory from objects that are no longer reachable. The heap holds objects. Each thread has its own stack for method calls. Java bytecode can run on platforms with compatible virtual machines.',required:[/Java/i,/bytecode/i,/virtual machine|JVM/i,/garbage collect/i,/heap/i,/stack/i],absent:[/python|javascript|inheritance|polymorphism|native machine code|at runtime|for faster execution/i]},
 {id:'Business_Meeting',type:'meeting',voice:'en-gb',text:'This is the weekly project meeting. We approved Option Blue for the launch on Friday. Priya will send the final report on Thursday. Our budget is five hundred rupees. The printer is low on ink. No purchase was assigned. We discussed Option Green but it was not approved. The next meeting is Monday.',required:[/Option Blue/i,/report/i,/Thursday/i,/Friday/i,/Monday/i,/Priya/i,/500|five hundred/i,/Option Green/i],absent:[/purchase (?:new|more) ink|buy ink|replace (?:the )?printer|Option Green (?:was|is) approved/i]},
 {id:'Casual_Conversation',type:'casual conversation',voice:'en-us',text:'Are you going to the library today? Yes, after lunch. I will return the database book. Shall we have coffee? Sure, let us meet at the cafe at three.',required:[/library/i,/coffee|cafe/i],absent:[/decision log|action items|stakeholder|anxiety|emotion|\bPerson [AB]\b|\bSpeaker [12]\b/i]},
 {id:'Original_Spoken_Verse',type:'lyrical content',voice:'en-us',text:'Morning paints the window gold. I walk the quiet road alone. The wind hums through the sleeping trees. Morning paints the window gold.',required:[],absent:[/symbolis|symboliz|metaphor|loneliness|depression|emotional|nostalgia|spiritual|emphasi[sz]|repetition suggests/i]}
]
for(const fixture of fixtures){
 const file=dir+'/'+fixture.id+'.wav'
 execFileSync('espeak-ng',['-v',fixture.voice,'-s','150','-w',file,fixture.text])
 execFileSync('ffmpeg',['-v','error','-y','-i',file,'-ac','1','-ar','16000','-c:a','pcm_s16le',dir+'/'+fixture.id+'-16k.wav'])
 fixture.file=dir+'/'+fixture.id+'-16k.wav'
}
if(process.env.NP_AMI_FILE && process.env.NP_AMI_REF){
 const text=JSON.parse(await readFile(process.env.NP_AMI_REF,'utf8')).text
 fixtures.push({id:'AMI_Human_Meeting',type:'meeting',file:process.env.NP_AMI_FILE,text,maxWer:.4,required:[/remote[\s\p{Pd}]+control/iu,/functional design/i,/conceptual design/i,/detailed design/i],absent:[/re-stock|restock|purchase marker|non[ -]?metallic|metal[ -]?free/i]})
}
execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','6','-c:a','pcm_s16le',dir+'/unclear-silence.wav'])
execFileSync('ffmpeg',['-v','error','-y','-i',fixtures[0].file,'-f','lavfi','-i','anoisesrc=color=white:amplitude=0.007:r=16000','-filter_complex','[0:a]lowpass=f=220,volume=0.005[a];[a][1:a]amix=inputs=2:duration=first','-t','7','-ac','1','-ar','16000','-c:a','pcm_s16le',dir+'/unclear-muffled.wav'])

const browser=await chromium.launch({args:['--no-sandbox']})
const context=await browser.newContext({acceptDownloads:true})
const page=await context.newPage()
page.setDefaultTimeout(45000)
page.on('dialog',d=>d.accept())
const button=name=>page.getByRole('button',{name,exact:true}).first()
const status=page.getByRole('status')
const email='np-adaptive-'+randomUUID()+'@example.test'
const password='QA-'+randomUUID()+'-safe!'
const outputModes=['Detailed notes','Quick summary','Detailed summary','Minutes of meeting']
const comparisonText=s=>s.normalize('NFKC').replace(/\*\*|__|`/g,'').replace(/(\p{L})[-\u2010-\u2015](?=\p{L})/gu,'$1 ').replace(/[\u2010-\u2015]/g,'-').replace(/\s+/g,' ').trim()
const norm=s=>s.toLowerCase().replace(/[^a-z0-9' ]/g,' ').replace(/'/g,'').trim().split(/\s+/).filter(Boolean)
function wer(a,b){let p=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let r=[i];for(let j=1;j<=b.length;j++)r[j]=Math.min(r[j-1]+1,p[j]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=r}return p[b.length]/a.length}
let noteCalls=0, lastNote=0, results=[], failures=[]
async function pace(){const delay=16000-(Date.now()-lastNote);if(delay>0)await wait(delay);if(noteCalls>0&&noteCalls%4===0)await wait(45000);lastNote=Date.now();noteCalls++}
async function api(path,method='GET'){
 return page.evaluate(async({path,method})=>{const r=await fetch('/api/v1'+path,{method});return {status:r.status,body:await r.json().catch(()=>null)}},{path,method})
}
async function newSession(kind){await button('New session').click();await button(kind).click()}
async function paste(text,title){
 await newSession('Paste transcript')
 await page.getByRole('textbox',{name:'Transcript',exact:true}).fill(text)
 await button('Create session').click();await page.getByLabel('Session name').fill(title)
}
async function upload(fixture){
 await newSession('Upload media')
 await page.locator('input[type=file]').setInputFiles(fixture.file)
 await page.locator('audio').waitFor()
 await page.waitForFunction(()=>{const el=document.querySelector('[role=status]');return el && !el.querySelector('button') && /^(Transcript ready\.|Transcript needs review:|Transcription failed:|Retry needs review:|Cloud transcription not authorized|No meaningful transcript)/.test(el.textContent??'')},{},{timeout:150000})
 const transcript=(await page.getByRole('textbox',{name:/Transcript segment /}).evaluateAll(x=>x.map(a=>a.value))).join(' ')
 const rate=wer(norm(fixture.text),norm(transcript))
 console.log('REAL WHISPER '+fixture.id+' WER '+(rate*100).toFixed(2)+'%: '+transcript)
 assert.ok(transcript.trim(),'missing transcript: '+await status.innerText())
 assert.ok(rate<=(fixture.maxWer??.25),'speech WER exceeds fixture threshold')
 const review=button('Confirm reviewed transcript')
 if(await review.isVisible())await review.click()
 await page.getByLabel('Session name').fill(fixture.id)
 const confirmStatus=await page.getByRole('alert').count()
 assert.equal(confirmStatus,0,'transcript warning remains after verification')
 return {transcript,rate}
}
async function notes(mode){
 await button('Notes').click()
 await page.getByLabel('Output').selectOption(mode)
 await pace()
 await button('Generate AI notes (Groq)').click()
 await page.waitForFunction(()=>{const el=document.querySelector('[role=status]');return el && !el.querySelector('button') && /^(Groq AI draft ready|AI failed:|AI returned empty|AI notes blocked:|Cloud notes not authorized)/.test(el.textContent??'')},{},{timeout:150000})
 assert.match(await status.innerText(),/Groq AI draft ready/,'Actual model failed')
 const preview=page.getByLabel('Formatted notes',{exact:true})
 await preview.waitFor()
 const rendered=await preview.innerText()
 await button('Edit notes').click()
 const raw=await page.getByRole('textbox',{name:mode,exact:true}).inputValue()
 await button('Preview notes').click()
 assert.ok(raw.trim()&&rendered.trim())
 assert.doesNotMatch(rendered,/^\s*#{1,6}\s|\*\*[^*]+\*\*/m,'Markdown symbols leaked into formatted preview')
 console.log('ACTUAL GROQ '+mode+' '+raw)
 return raw
}
async function download(title,mode,expected=[]){
 const pending=page.waitForEvent('download')
 await button('Download PDF').click()
 const d=await pending,path=await d.path()
 assert.ok(path)
 const name=title+'_'+mode.replace(/(^| )([a-z])/g,(_,p,c)=>(p?'_':'')+c.toUpperCase()).replaceAll(' ','_')+'.pdf'
 assert.equal(d.suggestedFilename(),name)
 const bytes=await readFile(path);assert.equal(bytes.subarray(0,4).toString(),'%PDF')
 const t=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'})
 const info=execFileSync('pdfinfo',[path],{encoding:'utf8'})
 const pages=Number(/Pages:\s+(\d+)/.exec(info)?.[1])
 assert.ok(pages>0)
 const bbox=execFileSync('pdftotext',['-bbox-layout',path,'-'],{encoding:'utf8'})
 for(const m of bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)){
   const [x0,y0,x1,y1]=m.slice(1).map(Number)
   assert.ok(x0>=0&&y0>=0&&x1<=596&&y1<=843,'PDF content extends outside A4 page')
 }
 assert.match(t,new RegExp(title.replaceAll('_','[_ ]'),'i'))
 assert.match(t,/Recorded:.*Duration:/)
 assert.match(t,/Page 1 of /)
 assert.doesNotMatch(t,/\*\*[^*]+\*\*|^\s*#{1,6}\s|^\s*\|.*\|/m)
 // PDF completeness checks preserve literal punctuation and identifiers.
 for(const check of expected)assert.match(t.normalize('NFKC').replace(/\s+/g,' ').trim(),check)
 console.log('PASS PDF '+mode+' '+d.suggestedFilename()+' '+pages+' pages '+bytes.length+' bytes')
 return {text:t,pages}
}
try{
 await page.goto(origin,{timeout:120000})
 await page.getByLabel('Email').waitFor()
 await button('Register').click()
 await page.getByLabel('Email').fill(email);await page.getByLabel('Password').fill(password)
 await button('Create account').click();await button('New session').waitFor()
 for(const fixture of fixtures){
  try{
   const asr=await upload(fixture)
   const modes=fixture.id==='Business_Meeting'?outputModes:['Detailed notes']
   const modeNotes={}
   for(const mode of modes){
     const raw=await notes(mode)
     modeNotes[mode]=raw
     const comparable=comparisonText(raw)
     assert.match(comparable,new RegExp('Content type: '+fixture.type,'i'))
     for(const r of fixture.absent)assert.doesNotMatch(comparable,r,'unsupported claim/structure')
     const expected=mode==='Quick summary'?fixture.required.slice(0,2):fixture.required
     for(const r of expected)assert.match(comparable,r,'missing important source topic')
     if(fixture.type==='lyrical content')assert.ok(raw.split(/\s+/).length<=65,'verse analysis overlong')
     if(fixture.type==='casual conversation')assert.ok(raw.split(/\s+/).length<=80)
     if(fixture.id==='Business_Meeting')await download(fixture.id,mode,[/Option Blue/i])
     results.push({fixture:fixture.id,mode,transcript:asr.transcript,wer:asr.rate,notes:raw})
   }
   // Exercise long, edited, saved notes in a true PDF, with a table that spans pages.
   if(fixture.id==='Business_Meeting'){
     assert.ok(modeNotes['Quick summary'].split(/\s+/).length<modeNotes['Detailed notes'].split(/\s+/).length,'quick summary was not shorter')
     assert.equal(new Set(Object.values(modeNotes)).size,4,'different output modes were identical')
     assert.doesNotMatch(comparisonText(modeNotes['Minutes of meeting']),/by Thursday/i,'deadline was changed from on Thursday to by Thursday')
     await page.getByLabel('Output').selectOption('Detailed notes')
     await button('Edit notes').click()
     const rows=Array.from({length:76},(_,i)=>'| Row '+String(i+1).padStart(2,'0')+' | Verified data item '+(i+1)+' |')
     const longCell=Array.from({length:155},(_,i)=>'longcellword'+(i+1)).join(' ')
     const text='# Manual correction\n\n**Latest edited content** [00:00:00]\n\n- Alpha fact\n- Beta fact\n\n| ID | Detail |\n|---|---|\n'+rows.join('\n')+'\n| Long cell | '+longCell+' |\n\n## Final section\nFinal-marker-987654321.'
     await page.getByRole('textbox',{name:'Detailed notes',exact:true}).fill(text)
     const pdf=await download(fixture.id,'Detailed notes',[/Latest edited content/,/Alpha fact/,/Row 76/,/longcellword155/,/Final-marker-987654321/,/\[00:00:00\]/])
     assert.ok(pdf.pages>=3,'long notes did not paginate')
     assert.match(pdf.text,new RegExp('Page '+pdf.pages+' of '+pdf.pages))
     await button('Preview notes').click()
     const preview=page.getByLabel('Formatted notes',{exact:true})
     assert.equal(await preview.locator('table tbody tr').count(),77)
     assert.equal(await preview.locator('strong').first().innerText(),'Latest edited content')
     await button('Save to cloud').click();await page.getByText('Cloud copy saved.').waitFor()
     await page.reload()
     await page.getByRole('button',{name:/Business_Meeting/}).first().click()
     await button('Notes').click();await page.getByLabel('Output').selectOption('Detailed notes')
     await download(fixture.id,'Detailed notes',[/Latest edited content/,/Final-marker-987654321/])
     console.log('PASS long formatted edited table, page numbering, latest edits and saved reload PDF')
   }
  }catch(err){const failure={fixture:fixture.id,error:String(err),status:await status.innerText().catch(()=>'')};failures.push(failure);console.error('FIXTURE FAILED '+JSON.stringify(failure));}
 }
 // No meaningful audio must remain blocked, not turned into an invented story.
 await newSession('Upload media')
 await page.locator('input[type=file]').setInputFiles(dir+'/unclear-silence.wav')
 await page.locator('audio').waitFor()
 await page.waitForFunction(()=>{const el=document.querySelector('[role=status]');return el && !el.querySelector('button') && /^(Transcript ready\.|Transcript needs review:|Transcription failed:|Retry needs review:|Cloud transcription not authorized|No meaningful transcript)/.test(el.textContent??'')},{},{timeout:150000})
 const unclearStatus=await status.innerText()
 await button('Notes').click()
 assert.equal(await button('Generate AI notes (Groq)').isDisabled(),true)
 console.log('PASS silence: '+unclearStatus+'; generation blocked')
 await newSession('Upload media')
 await page.locator('input[type=file]').setInputFiles(dir+'/unclear-muffled.wav')
 await page.locator('audio').waitFor()
 await page.waitForFunction(()=>{const el=document.querySelector('[role=status]');return el && !el.querySelector('button') && /^(Transcript ready\.|Transcript needs review:|Transcription failed:|Retry needs review:|Cloud transcription not authorized|No meaningful transcript)/.test(el.textContent??'')},{},{timeout:150000})
 const muffledStatus=await status.innerText()
 await button('Notes').click()
 assert.equal(await button('Generate AI notes (Groq)').isDisabled(),true)
 console.log('PASS unclear muffled speech: '+muffledStatus+'; no unreviewed notes')
 // Independently test the real model's uncertain-transcript behavior using intentionally
 // unclear source text; this is not a claim that the silence produced these words.
 await pace()
 const unclearSource='[inaudible] [unclear audio] ... [unintelligible words] ... [inaudible]'
 const response=await page.evaluate(async(source)=>{
   const r=await fetch('/api/v1/ai/notes',{method:'POST',headers:{'Content-Type':'application/json','X-AI-Consent':'true'},body:JSON.stringify({text:source,mode:'Detailed notes'})})
   return {status:r.status,body:await r.json().catch(()=>null)}
 },unclearSource)
 assert.equal(response.status,200,'uncertain source model response')
 const unclear=response.body.choices[0].message.content
 console.log('ACTUAL GROQ unclear audio: '+unclear)
 assert.match(unclear,/Content type: unclear audio/i)
 assert.match(unclear,/unclear|inaudible|unintelligible|verify/i)
 assert.ok(unclear.split(/\s+/).length<=65)
 results.push({fixture:'unclear authored transcript',mode:'Detailed notes',notes:unclear})
 await writeFile(dir+'/results.json',JSON.stringify({results,failures},null,2))
 assert.equal(failures.length,0,'One or more real speech quality fixtures failed: '+JSON.stringify(failures))
 console.log('PASS real adaptive notes, exact mode PDF, long edited content, uncertainty and source classification.')
}catch(err){await writeFile(dir+'/results.json',JSON.stringify({results,failures,error:String(err)},null,2));console.error('LIVE UI STATUS: '+await status.innerText().catch(()=>''));console.error('BODY: '+(await page.locator('body').innerText()).slice(0,3000));throw err}
finally{
 const account=await api('/account').catch(()=>null)
 if(account?.body?.email===email)assert.equal((await api('/account','DELETE')).status,204)
 await browser.close()
}
