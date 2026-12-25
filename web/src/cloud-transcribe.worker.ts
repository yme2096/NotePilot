// Uses the existing authenticated NotePilot Spring Boot API. API keys stay on Render.
// Audio is transferred only after the user explicitly approves each cloud run.
import { pcmPlaybackWav } from './media'
import { audioActivity, audioCoverage, languageWarning } from './transcription-quality'
import { selectWindowSegments } from './transcription-chunks'
import type { Segment } from './notes'

const sampleRate = 16000
// A 240s mono PCM WAV occupies ~7.7 MB, below the 10MB server cap.
const windowSize = 240 * sampleRate
const overlap = sampleRate * 2

async function submit(samples: Float32Array): Promise<{segments: unknown[]}> {
  const body = new FormData()
  body.append('file', pcmPlaybackWav(samples), 'recording.wav')
  let response: Response
  try {
    response = await fetch('/api/v1/ai/transcribe', {
      method:'POST', body, credentials:'same-origin',
      headers:{'X-AI-Consent':'true'}, signal:AbortSignal.timeout(100_000)
    })
  } catch {
    throw new Error('Cloud transcription timed out or lost connection. The original recording is still saved. Retry later.')
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error('Sign in to your NotePilot account before using cloud AI.')
    if (response.status === 403) throw new Error('Cloud AI consent or session origin rejected. Try again from the NotePilot website.')
    if (response.status === 413) throw new Error('Audio chunk was too large for the server.')
    if (response.status === 429) throw new Error('Groq Free quota or NotePilot safety limit reached. Retry after reset; your audio is safe.')
    throw new Error('Cloud transcription failed (HTTP ' + response.status + '). Original audio is preserved.')
  }
  const payload: unknown = await response.json()
  if (typeof payload !== 'object' || payload===null || !('segments' in payload) ||
      !Array.isArray(payload.segments)) throw new Error('Groq returned no timestamped transcript segments.')
  return {segments:payload.segments}
}

async function run(audio: Float32Array, language: string) {
  if (language !== 'english') throw new Error('Cloud interview demo supports English only.')
  if (!(audio instanceof Float32Array) || !audio.length || audio.length > sampleRate * 600 ||
      audio.some(x => !Number.isFinite(x))) throw new Error('Cloud demo accepts up to 10 minutes of valid audio.')
  const segments: Segment[] = []
  let active = false
  const count = Math.ceil(audio.length/windowSize)
  for (let chunkIndex=0; chunkIndex<count; chunkIndex++) {
    const start=chunkIndex*windowSize
    const end=Math.min(start+windowSize,audio.length)
    const readStart=Math.max(0,start-overlap)
    const readEnd=Math.min(audio.length,end+overlap)
    const samples=audio.slice(readStart,readEnd)
    const progress=Math.round(100*end/audio.length)
    self.postMessage({type:'status',message:'Cloud transcription · chunk '+(chunkIndex+1)+' of '+count})
    if (!audioActivity(samples).active) {
      self.postMessage({type:'chunk',segments:[],progress,silent:true})
      continue
    }
    active=true
    const payload=await submit(samples)
    const candidates=payload.segments.map((raw:unknown) => {
      if (!raw || typeof raw !== 'object') throw new Error('Groq returned an invalid timestamp segment.')
      const part=raw as {start?:unknown;end?:unknown;text?:unknown;no_speech_prob?:unknown;avg_logprob?:unknown}
      if (typeof part.text!=='string' || typeof part.start!=='number' || typeof part.end!=='number' ||
          !Number.isFinite(part.start) || !Number.isFinite(part.end))
        throw new Error('Groq returned invalid speech timestamps.')
      if (typeof part.no_speech_prob==='number' && part.no_speech_prob > .6 &&
          typeof part.avg_logprob==='number' && part.avg_logprob < -1) return null
      return {text:part.text,timestamp:[part.start,part.end] as const}
    }).filter((v):v is {text:string;timestamp:readonly[number,number]}=>v!==null)
    const accepted=selectWindowSegments(candidates,{start,end,readStart,readEnd})
    segments.push(...accepted)
    self.postMessage({type:'chunk',segments:accepted,progress})
  }
  const coverage=audioCoverage(audio,segments)
  self.postMessage({
    type:'done',segments:segments.length,speechDetected:active,
    coverageWarning:coverage.activeSeconds>=1 && coverage.ratio<.55 ?
      'Transcript covers only '+Math.round(coverage.ratio*100)+'% of speech-like audio; review missing sections.':'',
    languageWarning:languageWarning(segments,language)
  })
}

self.onmessage=({data}:MessageEvent<{audio:Float32Array;language:string}>)=>{
  void run(data.audio,data.language).catch(error=>{
    self.postMessage({type:'error',message:error instanceof Error?error.message:'Cloud transcription failed.'})
  })
}
