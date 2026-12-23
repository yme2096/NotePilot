export const sampleRate = 16000
const windowSamples = sampleRate * 28
const overlapSamples = sampleRate * 2

export function* transcriptionWindows(samples: number) {
  for (let start = 0; start < samples; start += windowSamples) {
    const end = Math.min(start + windowSamples, samples)
    yield {
      start, end,
      readStart: Math.max(0, start - overlapSamples),
      readEnd: Math.min(samples, end + overlapSamples),
    }
  }
}

type Window = ReturnType<typeof transcriptionWindows> extends Generator<infer T> ? T : never
type Chunk = { timestamp: readonly [number | null, number | null]; text: string }

export function selectWindowSegments(chunks: Chunk[], window: Window) {
  const base = window.readStart / sampleRate
  const duration = (window.readEnd - window.readStart) / sampleRate
  return chunks.flatMap(chunk => {
    const [start, end] = chunk.timestamp
    const text = chunk.text.trim()
    if (start == null || !Number.isFinite(start) || (end != null && !Number.isFinite(end)) || !text) return []
    const stop = Math.min(end ?? duration, duration)
    if (start < 0 || start >= stop) return []
    const midpoint = (base + (start + stop) / 2) * sampleRate
    if (midpoint < window.start || midpoint >= window.end) return []
    return [{ start: base + start, end: base + stop, text }]
  })
}

