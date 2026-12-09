import { env, pipeline } from '@huggingface/transformers'
import { selectWindowSegments, transcriptionWindows } from './transcription-chunks'
type Recognizer = Awaited<ReturnType<typeof create>>
env.backends.onnx.wasm!.numThreads = 1
let recognizer: Recognizer | undefined
let activeModel = ''
function create(model: string, device: 'wasm' | 'webgpu') {
  return pipeline('automatic-speech-recognition', model, {
    device, dtype: device === 'webgpu' ? 'fp32' : 'q8',
    progress_callback: info => {
      if (info.status === 'progress') self.postMessage({ type: 'status', message: 'Downloading model · ' + Math.round(info.progress) + '%' })
    }
  })
}
self.onmessage = async ({data}) => {
  const { audio, model, language } = data as { audio: Float32Array; model: string; language: string }
  try {
    if (activeModel !== model || !recognizer) {
      await recognizer?.dispose()
      recognizer = await create(model, 'wasm')
      activeModel = model
    }
    for (const window of transcriptionWindows(audio.length)) {
      const samples = audio.subarray(window.readStart, window.readEnd)
      const progress = Math.round(100 * window.end / audio.length)
      if (!samples.some(sample => sample !== 0)) {
        self.postMessage({type:'chunk',segments:[],progress})
        continue
      }
      const result = await recognizer(samples, {
        return_timestamps: true, chunk_length_s: 28, stride_length_s: 4, task: 'transcribe',
        ...(language ? {language} : {})
      })
      const item = Array.isArray(result) ? result[0] : result
      const segments = selectWindowSegments(item.chunks ?? [], window)
      self.postMessage({type:'chunk',segments, progress})
    }
    self.postMessage({type:'done'})
  } catch (error) {
    self.postMessage({type:'error',message: error instanceof Error ? error.message : String(error)})
  }
}
