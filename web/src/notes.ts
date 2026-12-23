export type Segment = { start: number; end: number; text: string; speaker?: string }
export const modes = ['Detailed notes', 'Quick summary', 'Detailed summary', 'Minutes of meeting', 'Lecture notes', 'Video notes', 'Revision notes', 'Action items', 'Questions and answers', 'Custom notes'] as const
export type Mode = typeof modes[number]
export type Entry = { id: string; title: string; created: string; duration: number; segments: Segment[]; outputs: Partial<Record<Mode,string>>; favorite: boolean; deleted: boolean; tags?: string; transcriptionIssue?: string; staleOutputs?: Mode[]; transcriptReviewed?: boolean }
export function clock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60].map(v => String(v).padStart(2,'0')).join(':')
}
export const cite = (s: Segment) => '[' + clock(s.start) + '] ' + (s.speaker ? s.speaker + ': ' : '') + s.text
const tokens = (input: string) => input.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []
export function retrieve(segments: Segment[], question: string, limit = 5) {
  const words = new Set(tokens(question).filter(word => !['what','where','when','which','about','that','were','did','the','and','how','was'].includes(word)))
  return segments.map(s => ({s, score: new Set(tokens(s.text).filter(w => words.has(w))).size}))
    .filter(r => r.score > 0).sort((a,b) => b.score - a.score || a.s.start - b.s.start).slice(0,limit).map(r => r.s)
}
export function generate(entry: Entry, mode: Mode, focus = '', length = 'Medium') {
  const source = focus.trim() ? retrieve(entry.segments, focus, 100) : entry.segments
  if (!source.length) return 'No matching transcript passages.'
  const select = (pattern: RegExp) => source.filter(s => pattern.test(s.text)).map(s => '- ' + cite(s)).join('\n') || 'Not specified'
  const headings: string[] = ['# ' + entry.title, '> Extractive source excerpts — not AI-generated notes.']
  if (mode === 'Minutes of meeting') headings.push('Session created: ' + entry.created.slice(0,10), 'Meeting date: Not specified', 'Duration: ' + (entry.duration ? clock(entry.duration) : 'Not specified'), 'Participants: ' + ([...new Set(source.flatMap(s => s.speaker ? [s.speaker] : []))].join(', ') || 'Not specified'), '## Agenda\n' + select(/\bagenda\b/i), '## Decisions\n' + select(/\b(decided|approved|agreed|resolved)\b/i), '## Possible action items\n' + select(/\b(will|assigned|must|deadline|due date|follow.up)\b/i), '## Risks and open issues\n' + select(/\b(risk|blocker|unresolved|pending)\b/i), '## Next meeting\n' + select(/\bnext meeting\b/i))
  if (mode === 'Action items') headings.push('## Proposed tasks from the transcript\n' + select(/\b(will|should|must|assigned|task|due|by Friday|by Monday|follow up)\b/i))
  if (mode === 'Questions and answers') headings.push('## Questions and answers mentioned\n' + select(/\?|\b(asked|answered|question)\b/i))
  if (mode === 'Revision notes') headings.push('## Key definitions and review points\n' + select(/\b(means|defined|important|remember|for example|because)\b/i))
  if (mode === 'Lecture notes') headings.push('## Definitions and examples\n' + select(/\b(means|defined as|for example|formula)\b/i))
  const limits: Record<string,number> = {'Very short':3,Short:6,Medium:12,Detailed:24,Comprehensive:source.length}
  const count = mode === 'Quick summary' ? 4 : mode === 'Detailed summary' ? 12 : mode === 'Custom notes' ? limits[length] : source.length
  const selected = source.length <= count ? source : Array.from({length: count}, (_,i) => source[Math.floor(i * source.length / count)])
  const sections = new Map<number,Segment[]>()
  for (const segment of selected) {
    const minute = Math.floor(segment.start / 300) * 5
    if (!sections.has(minute)) sections.set(minute,[])
    sections.get(minute)!.push(segment)
  }
  headings.push('## ' + (mode === 'Minutes of meeting' ? 'Discussion' : 'Transcript highlights'))
  for (const [minute, segments] of sections) {
    if (sections.size > 1) headings.push('### From ' + clock(minute * 60))
    headings.push(segments.map(s => '- ' + cite(s)).join('\n'))
  }
  return headings.join('\n\n')
}
export function subtitles(segments: Segment[], vtt: boolean) {
  function stamp(n: number) {
    return clock(n) + (vtt ? '.' : ',') + String(Math.floor((n % 1) * 1000)).padStart(3,'0')
  }
  return (vtt ? 'WEBVTT\n\n' : '') + segments.map((s,i) => (i+1) + '\n' + stamp(s.start) + ' --> ' + stamp(s.end) + '\n' + s.text.replace(/\r?\n/g,' ')).join('\n\n') + '\n'
}
