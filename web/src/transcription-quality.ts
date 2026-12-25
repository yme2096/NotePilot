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
  const threshold = Math.max(0.0025, Math.min(floor * 2.8, (sorted[Math.floor(sorted.length*.9)] ?? 0)*.4))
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
  if (!segments.length || segments.every(s=>!hasWords(s.text))) {
    return {blocking:true,warnings:[expectedSpeech ?
      'Speech-like audio was detected but no transcript was produced. Retry with a more accurate model.' :
      'No meaningful transcript available. Review the recording before generating notes.'],suspicious:[]}
  }
  const repeats = new Map<string, number[]>()
  let invalid = 0, meaningful = 0
  for (const [i,s] of segments.entries()) {
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 ||
      s.end < s.start || (duration > 0 && (s.start >= duration || s.end > duration + .25)) || (i>0 && s.start < segments[i-1].start)) invalid++
    const key = canonical(s.text)
    const words=key.split(' ').filter(Boolean)
    if(words.length>=12 && new Set(words).size<=Math.max(2,words.length*.15)) suspicious.push(i)
    if (key.length >= 8 && key.split(' ').length >= 3) {
      meaningful++
      repeats.set(key,[...(repeats.get(key) ?? []),i])
    }
  }
  if (segments.some(s=>s.text.includes('\uFFFD'))) warnings.push('The decoder returned malformed text. Retry with another model.')
  if (invalid) warnings.push('Some transcript timestamps are invalid or outside the recording.')
  // Repetition is a review signal, not a deletion rule: speakers can legitimately repeat words.
  for (const indices of repeats.values()) {
    if (indices.length < 3) continue
    const separated = indices.some((idx,j)=>j > 0 && segments[idx].start - segments[indices[j-1]].end >= 1)
    if (separated || indices.length >= 3 && indices.length / segments.length >= .6) suspicious.push(...indices)
  }
  if (suspicious.length) warnings.push('Repeated phrases or tokens may indicate hallucination. Compare the recording and retry.')
  // Model hallucinations can differ by a leading token or contraction. Flag
  // clusters of near-identical phrases without changing the transcript.
  const candidates=segments.map((s,i)=>({i,words:new Set(canonical(s.text).split(' ').filter(Boolean))})).filter(x=>x.words.size>=4)
  for(let i=0;i<candidates.length;i++){
    const a=candidates[i],matches=[a.i]
    // Bound comparison work on long sessions, including repeated neighboring windows.
    for(let j=i+1;j<Math.min(candidates.length,i+16);j++){
      const b=candidates[j],shared=[...a.words].filter(w=>b.words.has(w)).length
      if(shared/Math.max(a.words.size,b.words.size)>=.8)matches.push(b.i)
    }
    if(matches.length>=3)suspicious.push(...matches)
  }
  if(suspicious.length && !warnings.some(w=>w.startsWith('Repeated phrases'))) warnings.push('Near-identical phrases may indicate hallucination. Compare the recording and retry.')
  if (!meaningful && expectedSpeech) warnings.push('Speech-like audio was detected but the words appear unreliable.')
  return {blocking: Boolean(warnings.length),warnings,suspicious:[...new Set(suspicious)].sort((a,b)=>a-b)}
}

// Noise and speech labels are evidence of sound, not transcribed words.
export function hasWords(text: string) {
  return /\p{L}/u.test(text.replace(/\[[^\]]*\]|\([^)]*\)|<[^>]*>/g,''))
}

// Energy coverage is a conservative review heuristic, not a trained VAD.
// Use the same frame thresholds as audioActivity; count speech-like frames
// falling inside an actual word-bearing interval (with timestamp tolerance).
export function audioCoverage(samples: Float32Array, segments: Segment[], offset=0, sampleRate=16000) {
  const frame = Math.max(1,Math.floor(sampleRate*.03))
  const levels: number[] = []
  for(let start=0;start<samples.length;start+=frame) {
    let energy=0
    const end=Math.min(start+frame,samples.length)
    for(let i=start;i<end;i++) energy+=samples[i]*samples[i]
    levels.push(Math.sqrt(energy/(end-start)))
  }
  const sorted=[...levels].sort((a,b)=>a-b)
  const threshold=Math.max(.0025,Math.min((sorted[Math.floor(sorted.length*.2)]??0)*2.8,(sorted[Math.floor(sorted.length*.9)]??0)*.4))
  const intervals=segments.filter(s=>hasWords(s.text)).sort((a,b)=>a.start-b.start)
  let cursor=0
  let active=0,covered=0
  for(const [i,rms] of levels.entries()) {
    if(rms<threshold)continue
    active++
    const t=offset+(i+.5)*frame/sampleRate
    while(cursor<intervals.length && intervals[cursor].end+.25<t) cursor++
    if(cursor<intervals.length && t>=intervals[cursor].start-.25 && t<=intervals[cursor].end+.25)covered++
  }
  return {activeSeconds:active*frame/sampleRate,coveredSeconds:covered*frame/sampleRate,ratio:active?covered/active:1}
}

// Explicit language selection is not proof of what was spoken. Flag a
// different dominant Indic script; leave Latin code-switching intact.
export function languageWarning(segments: Segment[], language: string) {
  const text=segments.map(s=>s.text).join(' ')
  const count=(pattern:RegExp)=>(text.match(pattern)??[]).length
  const counts={telugu:count(/\p{Script=Telugu}/gu),hindi:count(/\p{Script=Devanagari}/gu),tamil:count(/\p{Script=Tamil}/gu),arabic:count(/\p{Script=Arabic}/gu),cyrillic:count(/\p{Script=Cyrillic}/gu),greek:count(/\p{Script=Greek}/gu),hangul:count(/\p{Script=Hangul}/gu)}
  const entries=Object.entries(counts).sort((a,b)=>b[1]-a[1])
  const [script,amount]=entries[0]
  if(amount>=8 && amount>2*entries[1][1] && ((language==='telugu' || language==='hindi') && script!==language || language==='english' && amount>count(/\p{Script=Latin}/gu))) {
    return 'The transcript uses an unexpected script for the selected language. Review the recording and retry with the correct language.'
  }
  return ''
}

// Return only a replacement eligible to save. Never erase prior user work
// because a new recognition attempt failed its quality gate.
export function eligibleReplacement<T>(candidate:T, previous:T|undefined, issue:string) {
  return previous && issue ? undefined : candidate
}
