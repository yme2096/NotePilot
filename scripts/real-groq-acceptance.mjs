// Genuine Groq Free integration acceptance against a disposable Spring Boot/Postgres stack.
// Never print GROQ_API_KEY. Run only when a protected GitHub Actions secret is configured.
// Uses public-domain JFK speech, not a mocked model, and deletes disposable accounts.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'

const base = process.env.NOTEPILOT_ORIGIN ?? 'http://localhost:8080'
const durationSeconds = 11
const reference = 'And so my fellow Americans ask not what your country can do for you ask what you can do for your country'
const normalize = text => text.toLowerCase().replace(/[^a-z\s]/g,' ').trim().split(/\s+/).filter(Boolean)
function wer(truth, hypothesis) {
  const a=normalize(truth), b=normalize(hypothesis)
  let prior=Array.from({length:b.length+1},(_,i)=>i)
  for(let i=1;i<=a.length;i++){
    const row=[i]
    for(let j=1;j<=b.length;j++)
      row[j]=Math.min(row[j-1]+1,prior[j]+1,prior[j-1]+(a[i-1]===b[j-1]?0:1))
    prior=row
  }
  return prior[b.length]/a.length
}
function cookie(response){
  const value=response.headers.get('set-cookie')
  assert.match(value??'',/notepilot_session=/)
  return value.split(';',1)[0]
}
const headers={Origin:base}
async function request(path,options={}){
  return fetch(base+'/api/v1'+path,{
    ...options,
    headers:{...headers,...options.headers},signal:AbortSignal.timeout(110000)
  })
}
async function ready(){
  for(let i=0;i<25;i++){
    const res=await request('/health').catch(()=>null)
    if(res?.ok)return
    await delay(1000)
  }
  throw Error('Disposable NotePilot service unavailable')
}
function makeWav(bytes,seconds=durationSeconds){
  const source=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  assert.equal(String.fromCharCode(...bytes.slice(0,4)),'RIFF')
  assert.equal(String.fromCharCode(...bytes.slice(8,12)),'WAVE')
  assert.equal(source.getUint16(22,true),1,'fixture must be mono')
  assert.equal(source.getUint16(34,true),16,'fixture must be 16-bit PCM')
  assert.equal(source.getUint32(24,true),16000,'fixture sample rate must be 16 kHz')
  // ffmpeg WAV files may include a LIST metadata chunk: locate the real data atom
  // rather than assuming every WAV has a 44-byte header.
  let begin=-1
  for(let i=12;i+8<bytes.length;){
    const label=String.fromCharCode(...bytes.slice(i,i+4))
    const size=source.getUint32(i+4,true)
    if(label==='data'){begin=i+8;break}
    i+=8+size+(size%2)
  }
  assert.ok(begin>0,'PCM WAV data chunk not found')
  const pcm=bytes.slice(begin)
  const desired=seconds*16000*2
  const raw=new Uint8Array(desired)
  for(let i=0;i<desired;i+=pcm.length)
    raw.set(pcm.slice(0,Math.min(pcm.length,desired-i)),i)
  const out=new Uint8Array(desired+44)
  const view=new DataView(out.buffer)
  function ascii(offset,s){for(let i=0;i<s.length;i++)view.setUint8(offset+i,s.charCodeAt(i))}
  ascii(0,'RIFF');view.setUint32(4,desired+36,true);ascii(8,'WAVE')
  ascii(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true)
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true)
  ascii(36,'data');view.setUint32(40,desired,true);out.set(raw,44)
  return out
}
await ready()
const email='notepilot-groq-gate-'+randomUUID()+'@example.test'
const password='Test-'+randomUUID()+'-Strong!'
const registered=await request('/register',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({email,password})
})
assert.equal(registered.status,201,'Could not register demo-test user')
const session=cookie(registered)
const authenticated={Cookie:session,'X-AI-Consent':'true'}
async function transcript(audio,part) {
  const form=new FormData()
  form.append('file',new Blob([audio],{type:'audio/wav'}),part+'.wav')
  const response=await request('/ai/transcribe',{method:'POST',headers:authenticated,body:form})
  const payload=await response.json().catch(()=>({}))
  assert.equal(response.status,200,'Real Groq transcription HTTP '+response.status)
  assert.ok(Array.isArray(payload.segments),'Real Groq omitted timestamp segments')
  return payload.segments
}
async function transcribeM4a(bytes) {
  const body=new FormData()
  body.append('file',new Blob([bytes],{type:'audio/mp4'}),'public-jfk.m4a')
  const response=await request('/ai/transcribe-m4a',{method:'POST',headers:authenticated,body})
  const result=await response.json().catch(()=>({}))
  assert.equal(response.status,200,'Real Groq M4A compatibility HTTP '+response.status)
  assert.ok(result.duration>=10 && result.duration<=15,'M4A server duration is incorrect')
  assert.ok(result.segments?.length>0,'Real Groq did not transcribe the public M4A recording')
  return result
}
async function notes(source,mode){
  const response=await request('/ai/notes',{
    method:'POST',headers:{...authenticated,'Content-Type':'application/json'},
    body:JSON.stringify({text:source,mode})
  })
  const payload=await response.json().catch(()=>({}))
  assert.equal(response.status,200,'Real Groq '+mode+' HTTP '+response.status)
  assert.equal(payload.choices?.[0]?.finish_reason,'stop','Real Groq response truncated')
  const text=payload.choices?.[0]?.message?.content
  assert.ok(typeof text==='string' && text.trim().length>80,mode+' lacked substantive content')
  assert.match(text,/\b(?:Americans|country|citizens|serve|service)\b/i,mode+' unrelated to source')
  assert.match(text,/\[00:00:00\]/,mode+' failed to cite source')
  assert.doesNotMatch(text,/\b(?:approved budget|assigned to|deadline|named owner)\b/i,mode+' invented decisions or owners')
  return text
}
try {
  const fixture=new Uint8Array(await readFile(process.env.JFK_WAV_PATH??'/tmp/notepilot-test-16k.wav'))
  // The first 11 seconds are genuine public-domain English speech; all inference
  // uses Groq Free, not synthetic or mocked transcription.
  const first=await transcript(makeWav(fixture,11),'jfk-real-speech')
  const text=first.map(x=>x.text).join(' ')
  const score=wer(reference,text)
  console.log('REAL GROQ Whisper-Large-v3 JFK 11s WER:',(score*100).toFixed(1)+'%')
  assert.ok(score<=.25,'Real Groq speech quality below 75% word accuracy on known JFK control')
  const m4a=await transcribeM4a(new Uint8Array(
    await readFile(process.env.JFK_M4A_PATH??'/tmp/notepilot-public-jfk.m4a')))
  const m4aWer=wer(reference,m4a.segments.map(x=>x.text).join(' '))
  console.log('REAL GROQ Windows M4A direct-fallback WER:',(m4aWer*100).toFixed(1)+'%')
  assert.ok(m4aWer<=.25,'M4A provider transcription failed reference benchmark')
  const source=first.map(x=>'[00:00:'+String(Math.floor(x.start)).padStart(2,'0')+'] '+x.text.trim()).join('\n')
  for(const mode of ['Detailed notes','Quick summary','Detailed summary','Minutes of meeting']){
    const answer=await notes(source,mode)
    console.log('REAL GROQ GPT-OSS 120B '+mode+':',answer.length,'characters; cited source and key theme')
  }
  // Actual Whisper inference on a 5-minute waveform, sent as two bounded
  // 4-minute and 1-minute requests. Repeated JFK is an endurance fixture, NOT
  // evidence that a unique five-minute conversational meeting is accurate.
  const longA=await transcript(makeWav(fixture,240),'public-jfk-240sec')
  const longB=await transcript(makeWav(fixture,60),'public-jfk-60sec')
  const valid=(segments,duration)=>segments.filter(s=>
    typeof s.text==='string' && s.text.trim() &&
    Number.isFinite(s.start) && Number.isFinite(s.end) &&
    s.start>=0 && s.end>s.start && s.end<=duration+1)
  const a=valid(longA,240),b=valid(longB,60)
  console.log('REAL GROQ 300s public-speech endurance: first 240s =',a.length,
    'timestamped segments; remaining 60s =',b.length,'segments')
  assert.ok(a.length>=10 && b.length>=2,'Real provider lost speech over a five-minute recording.')
  console.log('PASS: real Groq Free Whisper and GPT-OSS credentials, network, auth, notes modes, source control and 60s model workflow')
} finally {
  const deleted=await request('/account',{method:'DELETE',headers:{Cookie:session}})
  assert.equal(deleted.status,204,'Temporary test account cleanup')
}
