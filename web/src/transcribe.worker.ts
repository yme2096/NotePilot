import { env, pipeline } from '@huggingface/transformers'
import { selectWindowSegments, transcriptionWindows } from './transcription-chunks'
import { normalizeSpeech } from './audio-signal'
import { audioActivity, audioCoverage, languageWarning } from './transcription-quality'

// All audio entering this worker is 16-kHz mono Float32 PCM from media.decode().
env.backends.onnx.wasm!.numThreads = 1
type Recognizer = Awaited<ReturnType<typeof create>>
let recognizer: Recognizer | undefined
let activeModel = ''
function create(model: string) {
  return pipeline('automatic-speech-recognition', model, {
    device: 'wasm', dtype: 'q8',
    progress_callback: info => {
      if (info.status === 'progress')
        self.postMessage({ type: 'status', message: 'Downloading local speech model · ' + Math.round(info.progress) + '%' })
    }
  })
}
self.onmessage = async ({data}: MessageEvent<{audio:Float32Array;model:string;language:string}>) => {
  const {audio,model,language} = data
  try {
    if (!language) throw new Error('Select a spoken language for local Whisper. Automatic language detection is unavailable in this browser engine.')
    if (!(audio instanceof Float32Array) || !audio.length || audio.some(x=>!Number.isFinite(x)))
      throw new Error('Decoded microphone audio is invalid. Keep the original recording and retry.')
    let activeWindows = 0
    let transcriptSegments = 0
    const allSegments: ReturnType<typeof selectWindowSegments> = []
    for (const window of transcriptionWindows(audio.length)) {
      // Copy ensures that each window has an independent PCM buffer. Never reuse an encoder input.
      const samples = audio.slice(window.readStart,window.readEnd)
      const progress = Math.round(100 * window.end / audio.length)
      const activity = audioActivity(samples)
      if (!activity.active) {
        self.postMessage({type:'chunk',segments:[],progress,silent:true})
        continue
      }
      activeWindows++
      if(activeModel !== model || !recognizer) {
        await recognizer?.dispose()
        recognizer=await create(model)
        activeModel=model
      }
      // Screen original PCM before gain changes; do not amplify silence.
      const conditioned=activity.rms<.04 ? normalizeSpeech(samples): samples
      const result = await recognizer(conditioned, {
        return_timestamps:true, chunk_length_s:28, stride_length_s:2,
        task:'transcribe',
        ...(language ? {language} : {})
      })
      const item = Array.isArray(result) ? result[0] : result
      const segments = selectWindowSegments(item.chunks ?? [],window)
      transcriptSegments += segments.length
      allSegments.push(...segments)
      self.postMessage({type:'chunk',segments,progress,silent:false})
    }
    const coverage=audioCoverage(audio,allSegments)
    const coverageWarning=coverage.activeSeconds >= 1 && coverage.ratio < .55
      ? 'Transcript covers only '+Math.round(coverage.ratio*100)+'% of speech-like audio. Retry or review the missing sections.' : ''
    self.postMessage({type:'done',speechDetected:activeWindows > 0,segments:transcriptSegments,coverageWarning,languageWarning:languageWarning(allSegments,language)})
  } catch(error) {
    self.postMessage({type:'error',message:error instanceof Error ? error.message : String(error)})
  }
}
