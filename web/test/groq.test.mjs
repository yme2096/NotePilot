import test from 'node:test'
import assert from 'node:assert/strict'
import { wav,groqTranscribe,groqNotes,textSections } from '../src/groq.ts'
import {validateTopicCoverage} from '../src/notes-quality.ts'
import {assessTranscript} from '../src/transcription-quality.ts'
test('WAV conversion preserves signed PCM and 16 kHz mono format',async()=>{
 const view=new DataView(await wav(new Float32Array([-1,0,.5,1])).arrayBuffer())
 assert.equal(view.getUint32(24,true),16000);assert.equal(view.getUint16(22,true),1)
 assert.equal(view.getUint16(34,true),16)
 assert.deepEqual([44,46,48,50].map(i=>view.getInt16(i,true)),[-32768,0,16384,32767])
})
test('silent audio never leaves browser',async()=>{
 const events=[]
 await groqTranscribe(new Float32Array(16000),'english','key',e=>events.push(e),()=>assert.fail('must not upload silence'))
 assert.equal(events.at(-1).speechDetected,false)
})
test('speech response uses explicit English and timestamps, not model-invented defaults',async()=>{
 const events=[],samples=new Float32Array(32000).fill(.1)
 await groqTranscribe(samples,'english','key',e=>events.push(e),async(url,req)=>{
   assert.equal(url,'https://api.groq.com/openai/v1/audio/transcriptions')
   assert.equal(req.body.get('language'),'en');assert.equal(req.body.get('model'),'whisper-large-v3')
   assert.equal(req.body.get('file').size,44+samples.length*2)
   return Response.json({segments:[{start:.1,end:1.8,text:'NotePilot records and summarizes meetings.'}]})
 })
 assert.deepEqual(events.find(e=>e.type==='chunk').segments,[{start:.1,end:1.8,text:'NotePilot records and summarizes meetings.'}])
})
test('quota error is explicit and no completion is emitted',async()=>{
 const events=[]
 await assert.rejects(groqTranscribe(new Float32Array(32000).fill(.1),'english','key',e=>events.push(e),async()=>new Response('',{status:429})),/quota/)
 assert.ok(!events.some(e=>e.type==='done'))
})
test('invalid timestamp response cannot become a completed transcript',async()=>{
 await assert.rejects(groqTranscribe(new Float32Array(32000).fill(.1),'english','key',()=>{},async()=>Response.json({segments:[{start:'0',end:1,text:'test words here'}]})),/timestamps/)
})
test('long notes preserve all sections and reject incomplete or unrelated drafts',async()=>{
 const input={key:'key',text:'[00:00:00] NotePilot records meetings, transcribes speech and exports detailed notes.',mode:'Detailed notes'}
 const events=[]
 await groqNotes(input,e=>events.push(e),async(url,req)=>{
   assert.equal(url,'https://api.groq.com/openai/v1/chat/completions')
   assert.equal(JSON.parse(req.body).model,'openai/gpt-oss-120b')
   return Response.json({choices:[{finish_reason:'stop',message:{content:'# NotePilot meetings\nNotePilot records meetings and exports notes. [00:00:00]'}}]})
 })
 assert.match(events.at(-1).text,/NotePilot meetings/)
 assert.equal(textSections('x'.repeat(10001)).join('').length,10001)
 for(const response of [{finish_reason:'length',message:{content:'partial'}},{finish_reason:'stop',message:{content:'The weather forecast expects rain tomorrow.'}}]){
   await assert.rejects(groqNotes(input,()=>{},async()=>Response.json({choices:[response]})),/incomplete|topic|timestamp/)
 }
})
test('actual turbo hallucination pattern fails review without deleting repeated speech',()=>{
 const texts=["I'm not going to die.","I'm not going to die.","I'm not going to die.","Baba, I'm going to die.","I'm going to die.","I'm going to die."]
 const segments=texts.map((text,i)=>({start:2*i,end:2*i+1.9,text}))
 assert.equal(assessTranscript(segments,15.06,true).blocking,true)
 assert.equal(segments.length,6)
})
test('topic mismatch is not an AI success',()=>{
 assert.throws(()=>validateTopicCoverage('The following is a discussion of weather forecasts.','NotePilot records microphone audio, transcribes meetings, produces summaries and exports documents.'),/source topic/)
})

