import {pipeline,env} from '@huggingface/transformers';
import {wordErrorRate,characterErrorRate} from '../src/quality-metrics.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
// Public-data-only diagnostic. Run from web/ using Node 22+ and ffmpeg.
// Stores fetched public audio in a temporary directory.
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'notepilot-fleurs-'));
let failed=false;
const fixtures=[];
for(const [config,language] of [['en_us','english'],['hi_in','hindi'],['te_in','telugu']]){
 try {
 const response=await fetch('https://datasets-server.huggingface.co/first-rows?dataset=google%2Ffleurs&config='+config+'&split=validation',{signal:AbortSignal.timeout(30_000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 for(const {row_idx,row} of (await response.json()).rows.slice(0,3)){
 const r=await fetch(row.audio[0].src,{signal:AbortSignal.timeout(30_000)}); if(!r.ok)throw Error('audio HTTP '+r.status);
 const f=path.join(temp,config+'-'+row_idx+'.wav'); fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));
 const b=execFileSync('ffmpeg',['-v','error','-i',f,'-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:10_000_000});
 fixtures.push({config,language,ref:row.transcription,pcm:new Float32Array(b.buffer,b.byteOffset,b.length/4).slice()})
 }
 }catch(e){failed=true;console.error('fixture blocked',config,e.message)}
}
for(const name of ['tiny','base','small']){
try{
if(!fixtures.length)break;
const engine=await pipeline('automatic-speech-recognition','onnx-community/whisper-'+name,{device:'cpu',dtype:'q8'});
for(const f of fixtures){const t=performance.now();const v=await engine(f.pcm,{language:f.language,task:'transcribe',return_timestamps:true,chunk_length_s:28,stride_length_s:2});console.log(JSON.stringify({name,config:f.config,ref:f.ref,hyp:v.text,wer:wordErrorRate(f.ref,v.text),cer:characterErrorRate(f.ref,v.text),seconds:(performance.now()-t)/1000,rss:process.memoryUsage().rss}))}
await engine.dispose();
}catch(e){failed=true;console.error('model blocked',name,e.message)}
}

fs.rmSync(temp,{recursive:true,force:true});
if(failed || fixtures.length!==9) process.exitCode=1;
