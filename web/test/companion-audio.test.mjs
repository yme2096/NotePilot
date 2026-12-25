import test from 'node:test'
import assert from 'node:assert/strict'
import {pcmPlaybackWav} from '../src/media.ts'
test('compatibility playback is 16k mono PCM and leaves the samples untouched',async()=>{
 const samples=new Float32Array([-1,0,.5,1])
 const wav=pcmPlaybackWav(samples)
 const view=new DataView(await wav.arrayBuffer())
 assert.equal(wav.type,'audio/wav')
 assert.equal(view.getUint16(22,true),1)
 assert.equal(view.getUint32(24,true),16000)
 assert.deepEqual([44,46,48,50].map(i=>view.getInt16(i,true)),[-32768,0,16384,32767])
 assert.deepEqual([...samples],[-1,0,.5,1])
})
