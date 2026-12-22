import type { Segment } from './notes'
export type QualityReport = { blocking: boolean; warnings: string[]; suspicious: number[] }
export function audioActivity(samples: Float32Array, sampleRate = 16000) {
  if (!samples.length) return { active: false, voicedSeconds: 0, peak: 0, rms: 0 }
  const frame = Math.max(1, Math.floor(sampleRate * 0.03))
  const levels: number[] = []
  let total = 0, peak = 0
  for (let begin = 0; begin < samples.length; begin += frame) {
    let sum = 0
    for (let i = begin; i < Math.min(samples.length, begin + frame); i++) {
      const v = Number.isFinite(samples[i]) ? samples[i] : 0
      sum += v * v
      total += v * v
      peak = Math.max(peak, Math.abs(v))
    }
    levels.push(Math.sqrt(sum / Math.min(frame, samples.length - begin)))
  }
  const sorted = [...levels].sort((a,b)=>a-b)
  const floor = sorted[Math.floor(sorted.length * .20)] ?? 0
  const threshold = Math.max(0.0025, floor * 2.8)
  const voiced = levels.filter(x=>x >= threshold).length
  const voicedSeconds = voiced * frame / sampleRate
  return {active: peak >= 0.006 && voicedSeconds >= Math.min(0.15, samples.length / sampleRate * .025),
    voicedSeconds, peak, rms: Math.sqrt(total / samples.length)}
}
function canonical(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim()
}
export function assessTranscript(segments: Segment[], duration = 0, expectedSpeech = false): QualityReport {
  const warnings: string[] = [], suspicious: number[] = []
  if (!segments.length || segments.every(s=>!s.text.trim())) {
    return {blocking:true,warnings:[expectedSpeech ?
      'Speech-like audio was detected but no transcript was produced. Retry with a more accurate model.' :
      'No meaningful transcript available. Review the recording before generating notes.'],suspicious:[]}
  }
  const repeats = new Map<string, number[]>()
  let invalid = 0, meaningful = 0
  for (const [i,s] of segments.entries()) {
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 ||
      s.end < s.start || (duration > 0 && s.end > duration + 3)) invalid++
    const key = canonical(s.text)
    if (key.length >= 8 && key.split(' ').length >= 3) {
      meaningful++
      repeats.set(key,[...(repeats.get(key) ?? []),i])
    }
  }
  if (invalid) warnings.push('Some transcript timestamps are invalid or outside the recording.')
  // Repetition is a review signal, not a deletion rule: speakers can legitimately repeat words.
  for (const indices of repeats.values()) {
    if (indices.length < 3) continue
    const separated = indices.some((idx,j)=>j > 0 && segments[idx].start - segments[indices[j-1]].end >= 1)
    if (separated) suspicious.push(...indices)
  }
  if (suspicious.length) warnings.push('Identical sentences recur across separate audio sections. Whisper may have hallucinated; compare the recording and retry.')
  if (!meaningful && expectedSpeech) warnings.push('Speech-like audio was detected but the words appear unreliable.')
  return {blocking: Boolean(warnings.length),warnings,suspicious:[...new Set(suspicious)].sort((a,b)=>a-b)}
}
