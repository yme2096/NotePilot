import test from 'node:test'
import assert from 'node:assert/strict'
import { audioActivity, assessTranscript } from '../src/transcription-quality.ts'
test('digital silence and low background noise never pass speech gate',()=>{
  assert.equal(audioActivity(new Float32Array(16000)).active,false)
  assert.equal(audioActivity(Float32Array.from({length:16000},()=>0.0001)).active,false)
})
test('sustained non-silent waveform is not silently discarded',()=>{
  const samples=Float32Array.from({length:32000},(_,i)=> i>3000 && i<23000 ? .15*Math.sin(i/10):0)
  assert.equal(audioActivity(samples).active,true)
})
test('reported unrelated sentence repeated four times is blocked for review without deleting it',()=>{
  const text="I don't know if I can do anything else."
  const segments=[0,6,12,18].map(start=>({start,end:start+4,text}))
  const report=assessTranscript(segments,25,true)
  assert.equal(report.blocking,true)
  assert.equal(report.suspicious.length,4)
  assert.equal(segments.length,4)
})
test('two legitimate repetitions are preserved without a false quality block',()=>{
  const segments=[{start:0,end:2,text:'Please repeat the launch plan.'},{start:4,end:6,text:'Please repeat the launch plan.'}]
  assert.equal(assessTranscript(segments,8,true).blocking,false)
})
test('missing transcript and invalid timestamp fail closed',()=>{
  assert.equal(assessTranscript([],5,true).blocking,true)
  assert.equal(assessTranscript([{start:21,end:40,text:'We discussed NotePilot.'}],5,true).blocking,true)
})
test('valid technical explanation remains usable',()=>{
 const segments=[{start:1,end:5,text:'NotePilot records online meetings.'},{start:6,end:10,text:'It generates transcript and useful study notes.'}]
 assert.equal(assessTranscript(segments,12,true).blocking,false)
})

import { audioCoverage, languageWarning } from '../src/transcription-quality.ts'
test('music-only annotations are not meaningful transcripts',()=>{
 assert.equal(assessTranscript([{start:0,end:10,text:'[MUSIC]'}],15,true).blocking,true)
})
test('adjacent repeated unrelated segments are flagged, not deleted',()=>{
 const segments=[0,2,4].map(start=>({start,end:start+2,text:'I will not let you go.'}))
 assert.equal(assessTranscript(segments,6,true).blocking,true)
 assert.equal(segments.length,3)
})
test('speech-like audio with a short hallucinated caption fails coverage',()=>{
 const pcm=Float32Array.from({length:16000*15},(_,i)=>i>=16000 && i<16000*14 ? .1*Math.sin(i*.07):0)
 const partial=audioCoverage(pcm,[{start:0,end:2,text:'I will not let you go.'}])
 assert.ok(partial.activeSeconds>10)
 assert.ok(partial.ratio<.2)
 assert.ok(audioCoverage(pcm,[{start:1,end:14,text:'A complete explanation of the project.'}]).ratio>.95)
 assert.equal(audioCoverage(pcm,[{start:0,end:15,text:'[Music]'}]).ratio,0)
})
test('wrong dominant Indic script is flagged but English code switching is allowed',()=>{
 assert.ok(languageWarning([{start:0,end:5,text:'தமிழ் மொழியில் ஒரு வாக்கியம்'}],'telugu'))
 assert.equal(languageWarning([{start:0,end:5,text:'NotePilot సమావేశాలను రికార్డ్ చేస్తుంది'}],'telugu'),'')
})
test('out of bounds timestamp near end is rejected',()=>{
 assert.equal(assessTranscript([{start:18,end:19,text:'This is outside the recording.'}],15.06,true).blocking,true)
})

test('repeated tokens inside one segment and malformed decoder text are flagged',()=>{
 assert.equal(assessTranscript([{start:0,end:8,text:'Words '+ 'Ґ '.repeat(50)}],8,true).blocking,true)
 assert.equal(assessTranscript([{start:0,end:8,text:'invalid � decode'}],8,true).blocking,true)
 assert.ok(languageWarning([{start:0,end:5,text:'مجھے یہ بات سمجھ نہیں آئی'}],'hindi'))
})

import { eligibleReplacement } from '../src/transcription-quality.ts'
test('a failed retranscription cannot overwrite previous saved transcript or notes',()=>{
 const previous={segments:[{text:'Verified words'}],outputs:{notes:'Verified notes'}}
 const failed={segments:[],outputs:{}}
 assert.equal(eligibleReplacement(failed,previous,'missing content'),undefined)
 assert.equal(previous.outputs.notes,'Verified notes')
 assert.equal(eligibleReplacement(failed,undefined,'missing content'),failed)
 assert.equal(eligibleReplacement(failed,previous,''),failed)
})
