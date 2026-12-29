import { configureOrtWeb, loadHuggingfaceModel } from 'onnx-asr-web/browser'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import moduleUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import { transcriptionWindows } from './transcription-chunks'
import { parakeetSegments } from './parakeet-segments'
import { audioActivity, audioCoverage } from './transcription-quality'
import type { Segment } from './notes'

// Pin the validated model export and execution runtime; no audio leaves the browser.
const MODEL='istupakov/parakeet-tdt-0.6b-v2-onnx'
const REVISION='13288b36e8b7a7e90d46f10cae60d9c5ec7b1d45'
configureOrtWeb({numThreads:1,wasmPaths:{wasm:wasmUrl,mjs:moduleUrl},proxy:false})
self.onmessage=async ({data}:MessageEvent<{audio:Float32Array;language:string}>)=>{
  try {
    const {audio,language}=data
    if(language!=='english') throw new Error('Parakeet is English-only. Choose the multilingual model for other languages.')
    if(!(audio instanceof Float32Array)||!audio.length||audio.some(x=>!Number.isFinite(x)))throw new Error('Decoded audio is invalid.')
    let model:Awaited<ReturnType<typeof loadHuggingfaceModel>>|undefined,activeWindows=0
    const segments:Segment[]=[]
    for(const window of transcriptionWindows(audio.length)){
      const samples=audio.slice(window.readStart,window.readEnd),progress=Math.round(window.end/audio.length*100)
      if(!audioActivity(samples).active){self.postMessage({type:'chunk',segments:[],progress,silent:true});continue}
      activeWindows++
      if(!model){
        self.postMessage({type:'status',message:'Loading accurate English Parakeet model (one-time ~650 MB download)…'})
        model=await loadHuggingfaceModel(MODEL,{revision:REVISION,quantization:'int8',sessionOptions:{executionProviders:['wasm']},skipRepoListing:true})
      }
      const result=await model.transcribeSamples(samples,16000)
      if(result.text.trim()&&!result.words.length)throw new Error('Recognition did not provide word timestamps; retry without replacing saved work.')
      const batch=parakeetSegments(result.words,window)
      segments.push(...batch)
      self.postMessage({type:'chunk',segments:batch,progress,silent:false})
    }
    const coverage=audioCoverage(audio,segments)
    const coverageWarning=coverage.activeSeconds>=1&&coverage.ratio<.55?'Transcript covers only '+Math.round(coverage.ratio*100)+'% of speech-like audio. Listen to the original and check your microphone or source.':''
    self.postMessage({type:'done',speechDetected:activeWindows>0,segments:segments.length,coverageWarning})
  }catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)})}
}
