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
