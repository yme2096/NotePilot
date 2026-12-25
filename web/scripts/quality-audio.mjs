// Local-only benchmark: do not commit recordings or reference transcripts.
// Usage from web/: node scripts/quality-audio.mjs /private/recording.weba /private/reference.txt english
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {pipeline,env} from '@huggingface/transformers'
import {normalizeSpeech} from '../src/audio-signal.ts'
import {audioCoverage,assessTranscript,languageWarning} from '../src/transcription-quality.ts'
import {wordErrorRate,characterErrorRate} from '../src/quality-metrics.ts'
const [path,referencePath,language]=process.argv.slice(2)
if(!path || !referencePath || !['english','telugu','hindi'].includes(language)){
 console.error('Expected an audio path, human-verified reference TXT, and explicit language (english/telugu/hindi).')
 process.exit(2)
}
const reference=readFileSync(referencePath,'utf8').trim()
if(!reference)throw Error('Reference transcript is empty.')
const raw=execFileSync('ffmpeg',['-v','error','-i',path,'-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:256*1024*1024})
const pcm=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4).slice()
if(pcm.length>16000*30)throw Error('This single-window diagnostic supports clips up to 30 seconds; use full browser benchmark for long recordings.')
let failed=false
for(const model of ['tiny','base','small']){
 let engine
 try{
  const load=performance.now()
  engine=await pipeline('automatic-speech-recognition','onnx-community/whisper-'+model,{device:'cpu',dtype:'q8'})
  const loadSeconds=(performance.now()-load)/1000
  for(const [conditioning,audio] of [['raw',pcm],['normalized',normalizeSpeech(pcm)]]){
   const t=performance.now()
   const output=await engine(audio,{language,task:'transcribe',return_timestamps:true,chunk_length_s:28,stride_length_s:2})
   const segments=(output.chunks??[]).map(c=>({start:c.timestamp[0],end:c.timestamp[1]??audio.length/16000,text:c.text}))
   const quality=assessTranscript(segments,audio.length/16000,true)
   const coverage=audioCoverage(audio,segments)
   console.log(JSON.stringify({model,conditioning,language,loadSeconds,inferenceSeconds:(performance.now()-t)/1000,
     rssBytes:process.memoryUsage().rss,duration:audio.length/16000,wer:wordErrorRate(reference,output.text),cer:characterErrorRate(reference,output.text),
     quality,coverage,languageWarning:languageWarning(segments,language),output}))
  }
 }catch(error){failed=true;console.error(model,error.message)}
 finally{await engine?.dispose()}
}
if(failed)process.exitCode=1
