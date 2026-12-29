import test from 'node:test'
import assert from 'node:assert/strict'
import {parakeetSegments} from '../src/parakeet-segments.ts'
import {transcriptionWindows,sampleRate} from '../src/transcription-chunks.ts'
import {pdfText} from '../src/pdf-text.ts'
test('overlapping recognition preserves each word once at boundary',()=>{
  const [a,b]=[...transcriptionWindows(60*sampleRate)]
  const words=[{word:'before',start:27,end:27.5},{word:'after',start:28.2,end:28.6}]
  const x=parakeetSegments(words,a)
  const y=parakeetSegments(words.map(w=>({...w,start:w.start-26,end:w.end-26})),b)
  assert.equal(x.map(s=>s.text).join(' '),'before')
  assert.equal(y.map(s=>s.text).join(' '),'after')
  assert.ok(y[0].start>=28)
})
test('rejects invalid timestamps, keeps independent genuine repetitions',()=>{
  const [w]=[...transcriptionWindows(10*sampleRate)]
  const r=parakeetSegments([{word:'hello',start:1,end:1.3},{word:'hello',start:2,end:2.3},{word:'bad',start:NaN,end:3}],w)
  assert.equal(r.map(s=>s.text).join(' '),'hello hello')
})
test('English PDF supports typography without corrupting non-Latin text',()=>{
  assert.equal(pdfText('“Meeting” — notes • it’s ready…'),'"Meeting" - notes - it\'s ready...')
  assert.throws(()=>pdfText('తెలుగు'),/Unicode PDF fonts/)
})
