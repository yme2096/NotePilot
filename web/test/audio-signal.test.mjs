import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSpeech } from '../src/audio-signal.ts'
test('digital silence stays silent after normalization',()=>{
 const result=normalizeSpeech(new Float32Array(16000))
 assert.equal(result.some(x=>x!==0),false)
})
test('low-amplitude signal is amplified without clipping and the source is unchanged',()=>{
 const original=Float32Array.from({length:16000},(_,i)=>0.02*Math.sin(i*.07)+0.05)
 const normalized=normalizeSpeech(original)
 const peak=Math.max(...normalized)
 assert.ok(peak>0.02 && peak<=1)
 assert.ok(Math.abs(normalized.reduce((a,b)=>a+b,0)/normalized.length)<0.001)
 assert.ok(Math.abs(original[0]-0.05)<0.000001)
})
test('invalid PCM is rejected',()=>assert.throws(()=>normalizeSpeech(Float32Array.of(NaN)),/invalid PCM/))
