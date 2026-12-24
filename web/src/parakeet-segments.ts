import { sampleRate } from './transcription-chunks.ts'
import type { Segment } from './notes'
export type Word = {word:string; start:number; end:number}
export type Window = {start:number;end:number;readStart:number;readEnd:number}
// Assign each word to precisely one core window. Retain sub-second source
// timestamps and group only contiguous words to avoid false missing intervals.
export function parakeetSegments(words:Word[],window:Window):Segment[] {
  const base=window.readStart/sampleRate, length=(window.readEnd-window.readStart)/sampleRate
  const accepted=words.flatMap(w=>{
    if (!w.word?.trim() || !Number.isFinite(w.start)||!Number.isFinite(w.end) || w.start<0 || w.start>=length || w.end<w.start) return []
    const end=Math.min(length,Math.max(w.end,w.start+.02))
    const midpoint=(base+(w.start+end)/2)*sampleRate
    return midpoint>=window.start && midpoint<window.end ? [{start:base+w.start,end:base+end,text:w.word.trim()}] : []
  }).sort((a,b)=>a.start-b.start)
  const segments:Segment[]=[]
  for(const word of accepted) {
    const previous=segments.at(-1)
    if(previous && word.start-previous.end<1 && word.end-previous.start<8 && !/[.!?]$/.test(previous.text)) {
      previous.text+=' '+word.text
      previous.end=Math.max(previous.end,word.end)
    } else segments.push({...word})
  }
  return segments
}
