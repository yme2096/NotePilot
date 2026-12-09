import { env, pipeline } from '@huggingface/transformers'
env.backends.onnx.wasm!.numThreads = 1

self.onmessage = async ({data}: MessageEvent<{text:string; mode:string}>) => {
  try {
    self.postMessage({status:'Loading the local writing model…'})
    const generate = await pipeline('text2text-generation','Xenova/flan-t5-small',{
      device:'wasm', dtype:'q8'
    })
    const text = data.text.trim()
    const chunks = text.match(/[\s\S]{1,950}(?:\s|$)|[\s\S]{1,950}/g) ?? []
    const output: string[] = []
    for (const [index, chunk] of chunks.entries()) {
      self.postMessage({status:'Writing section ' + (index + 1) + ' of ' + chunks.length + '…'})
      const result = await generate(
        'Write ' + data.mode.toLowerCase() + ' based only on the passage below. Preserve names, dates and decisions only when stated.\nPassage: ' + chunk,
        {max_new_tokens:155, do_sample:false, repetition_penalty:1.15}
      )
      const first = Array.isArray(result) ? result[0] : result
      const section = first.generated_text.trim()
      if (section) output.push(section)
    }
    if (!output.length) throw new Error('The local writing model returned no text.')
    self.postMessage({text:output.join('\n\n')})
  } catch(error) {
    self.postMessage({error:error instanceof Error ? error.message : String(error)})
  }
}