import {transcriptionWindows} from './transcription-chunks'
import {audioActivity,audioCoverage} from './transcription-quality'
import {parakeetSegments,type Word} from './parakeet-segments'
import type {Segment} from './notes'
self.onmessage=async({data}:MessageEvent<{audio:Float32Array;language:string;key:string}>)=>{
 try{
  const {audio,language,key}=data
  if(language!=='english')throw new Error('Local Large-v3 candidate is validated for English only. Select browser multilingual mode for other languages.')
  if(!key)throw new Error('Start the local AI companion and enter its session token.')
  if(!(audio instanceof Float32Array)||!audio.length||audio.some(x=>!Number.isFinite(x)))throw new Error('Decoded audio is invalid.')
  const segments:Segment[]=[]
  let activeWindows=0
  for(const window of transcriptionWindows(audio.length)){
   const samples=audio.slice(window.readStart,window.readEnd),progress=Math.round(window.end/audio.length*100)
   if(!audioActivity(samples).active){self.postMessage({type:'chunk',segments:[],progress,silent:true});continue}
   activeWindows++
   self.postMessage({type:'status',message:'Local CPU Large-v3 recognizing speech · '+progress+'%'})
   const response=await fetch('http://127.0.0.1:8765/transcribe',{method:'POST',headers:{'Content-Type':'application/octet-stream',Authorization:'Bearer '+key},body:samples.buffer,signal:AbortSignal.timeout(600000)})
   if(!response.ok)throw new Error('Local recognition companion rejected the request (HTTP '+response.status+'). Check the token and --asr-model.')
   const result=await response.json()
   if(!Array.isArray(result.words))throw new Error('Local model returned an invalid word response.')
   const batch=parakeetSegments(result.words as Word[],window)
   segments.push(...batch)
   self.postMessage({type:'chunk',segments:batch,progress})
  }
  const coverage=audioCoverage(audio,segments)
  const coverageWarning=coverage.activeSeconds>=1&&coverage.ratio<.55?'Transcript covers only '+Math.round(coverage.ratio*100)+'% of speech-like audio. Listen to the original and check the source.':''
  self.postMessage({type:'done',speechDetected:activeWindows>0,segments:segments.length,coverageWarning})
 }catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)})}
}
