import { env, pipeline } from '@huggingface/transformers'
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
    const size = 16000 * 120
    for (let offset = 0; offset < audio.length; offset += size) {
      const result = await recognizer(audio.subarray(offset, offset + size), {
        return_timestamps: true, chunk_length_s: 28, stride_length_s: 4, task: 'transcribe',
        ...(language ? {language} : {})
      })
      const item = Array.isArray(result) ? result[0] : result
      const base = offset / 16000
      const max = Math.min(size, audio.length - offset) / 16000
      const segments = (item.chunks ?? []).flatMap(chunk => {
        const [start, end] = chunk.timestamp
        const text = chunk.text.trim()
        const stop = Math.min(end ?? max, max)
        return text && start != null && start < stop ? [{ start: base + start, end: base + stop, text }] : []
      })
      self.postMessage({type:'chunk',segments, progress: Math.min(100, Math.round(100 * (offset + size) / audio.length))})
    }
    self.postMessage({type:'done'})
  } catch (error) {
    self.postMessage({type:'error',message: error instanceof Error ? error.message : String(error)})
  }
}
