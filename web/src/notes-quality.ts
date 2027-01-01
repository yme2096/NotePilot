// A successful inference response is not proof of factual accuracy.
// Reject empty, non-assistant, prompt-echo and obvious placeholder responses.
export function extractDraft(result: unknown): string {
  if(!Array.isArray(result) || !result.length) throw new Error('Local AI returned no draft.')
  const value=result[0]?.generated_text
  const message=Array.isArray(value)?value.at(-1):undefined
  const raw=typeof value==='string'?value:message?.role==='assistant'?message.content:''
  if(typeof raw!=='string') throw new Error('Local AI returned an invalid draft.')
  const text=raw.trim()
  if(!text || !/\p{L}/u.test(text) || /\[(?:insert|list|timestamp|placeholder)\b[^\]]*\]/i.test(text) || /(?:^|\n)[\s*-]*(?:\d+[.)]?|\*\*)\s*$/.test(text) || /<\|(?:im_start|im_end|endoftext)\|>|TRANSCRIPT EVIDENCE:|^\s*(?:user|system):/i.test(text) ||
     /^(?:not specified|n\/a|none|no (?:information|content)(?: available)?)\.?$/i.test(text)) {
    throw new Error('Local AI returned no usable notes. Previous notes and the original transcript are preserved.')
  }
  return text
}

export function noteInstructions(mode:string, focus='', length='Medium') {
 const instructions:Record<string,string>={
  'Detailed notes':'Use an informative title, introduction, topic and subtopic headings, explanations, definitions and examples where stated, and a grounded conclusion. Preserve key information.',
  'Quick summary':'Return a short title and 3–5 bullets of the main message, without extra section headings or unrelated detail.',
  'Detailed summary':'Write a cohesive overview and a paragraph per main topic, preserving concrete facts and conclusions.',
  'Minutes of meeting':'Separate agenda, discussion, decisions, actions (owner and due date only if stated), unresolved issues, and next steps.',
  'Lecture notes':'Organize learning objectives, concepts, definitions, explanations, examples, and revision questions derived from the lecture.',
  'Video notes':'Summarize in chronological topic sections, preserving demonstrated steps and stated examples.',
  'Revision notes':'Create concise recall points and definitions, with grounded quiz questions when appropriate.',
  'Action items':'List only explicitly stated tasks, with owner and due date when stated. If none are stated, say No action items stated.',
  'Questions and answers':'Extract stated questions and their answers; mark questions without an answer as unanswered. Do not invent answers.',
  'Custom notes':'Follow the requested focus and length, but do not invent anything beyond the recording. Focus: '+focus.slice(0,500)+'; Length: '+length+'.',
 }
 return instructions[mode]??instructions['Detailed notes']
}

// A cheap, deliberately limited factuality check. It cannot certify semantics.
// Source timestamps are removed before checking numbers and weekdays.
export function validateDraftFacts(draft:string, source:string) {
  const normalize=(s:string)=>s.replace(/\[\d{2}:\d{2}:\d{2}\]/g,'').toLowerCase()
  const body=normalize(draft), evidence=normalize(source)
  const stamp=/\[\d{2}:\d{2}:\d{2}\]/g
  const sourceTimes=new Set(source.match(stamp)??[])
  if((draft.match(stamp)??[]).some(t=>!sourceTimes.has(t)))
    throw new Error('Local AI introduced a timestamp not present in the source. Draft rejected.')
  const weekday=/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g
  const sourceDays=new Set(evidence.match(weekday)??[])
  if((body.match(weekday)??[]).some(day=>!sourceDays.has(day)))
    throw new Error('Local AI introduced a weekday not present in the source. Draft rejected.')
  // Check date/amount-like tokens, not list numbering or heading markers.
  const quantity=/\b\d+(?:[.,]\d+)?\s*(?:%|rupees?\b|dollars?\b|lakhs?\b|crores?\b|hours?\b|minutes?\b|days?\b|weeks?\b)/g
  const canonical=(value:string)=>value.replace(/\s+/g,'').replace(/s$/,'')
  const sourceQuantities=new Set((evidence.match(quantity)??[]).map(canonical))
  if((body.match(quantity)??[]).map(canonical).some(n=>!sourceQuantities.has(n)))
    throw new Error('Local AI introduced a quantity not present in the source. Draft rejected.')
  if(/\b(?:no|zero)\s+paid\s+api\s+budget\b/.test(evidence) && /\b(?:awaiting|waiting for|need(?:s|ed)?|approved)\s+(?:a\s+)?paid\s+api\s+budget\b/.test(body))
    throw new Error('Local AI contradicted the stated zero paid API budget. Draft rejected.')
  return draft
}

// A conservative lexical relevance check, not a semantic accuracy guarantee.
// Catch drafts about an unrelated subject, including nonempty generic answers.
export function validateTopicCoverage(draft:string,source:string,mode=''){
  if(mode==='Action items' && /^(?:#.*\n)?\s*no (?:explicit |stated )?action items (?:were )?stated[.!]?$/i.test(draft.trim()) && !/\b(will|must|assigned|task|due|deadline|action)\b/i.test(source))return draft
  if(mode==='Questions and answers' && /^no questions (?:were )?stated[.!]?$/i.test(draft.trim()) && !/\?|\b(asked|question)\b/i.test(source))return draft
  const stop=new Set('about after again also been before being could from have here into just like more most only other over same some such than that their them then there these they this those through under very want were what when where which while will with would your transcript source notes details section stated specified'.split(' '))
  const words=(s:string)=>s.toLowerCase().normalize('NFKC').replace(/\[\d{2}:\d{2}:\d{2}\]/g,'').match(/[\p{L}\p{M}]{4,}/gu)?.filter(w=>!stop.has(w))??[]
  const terms=new Set(words(source)), found=new Set(words(draft))
  if(terms.size>=4 && [...terms].filter(w=>found.has(w)).length<Math.min(3,Math.ceil(terms.size*.15)))
    throw new Error('AI notes do not cover enough of the source topic. Draft rejected; retry with a stronger model.')
  return draft
}


// A wrapper heading and a list of source timestamps are not substantive notes.
// Validate the model's actual response before adding any app-generated provenance.
export function validateDraftEvidence(draft:string, source:string,mode=''){
  if(mode==='Action items' && /^(?:#.*\n)?\s*no (?:explicit |stated )?action items (?:were )?stated[.!]?$/i.test(draft.trim()) && !/\b(will|must|assigned|task|due|deadline|action)\b/i.test(source))return draft
  if(mode==='Questions and answers' && /^no questions (?:were )?stated[.!]?$/i.test(draft.trim()) && !/\?|\b(asked|question)\b/i.test(source))return draft
  const stamps=/\[\d{2}:\d{2}:\d{2}\]/g
  const body=draft.replace(stamps,'').split(/\n/).filter(line=>!/^\s*#/.test(line)).join(' ').trim()
  const tokens=(s:string)=>s.match(/[\p{L}\p{M}\p{N}]+/gu)??[]
  const sourceBody=source.replace(stamps,'')
  if(tokens(body).length<Math.min(5,tokens(sourceBody).length))
    throw new Error('AI notes contain headings or insufficient substantive content. Draft rejected.')
  // A source reference must be supplied by the model, not appended afterwards.
  if(source.match(stamps)?.length && !draft.match(stamps)?.length)
    throw new Error('AI notes are missing source timestamp references. Draft rejected.')
  return validateTopicCoverage(validateDraftFacts(draft,source),source,mode)
}


export const contentTypes = ['lecture','meeting','technical tutorial','presentation','casual conversation','lyrical content','unclear audio'] as const
export type ContentType = typeof contentTypes[number]
export type AdaptiveDraft = {type:ContentType; body:string}
const timeToken = /\[\d{1,2}:\d{2}(?::\d{2})?[^\]\r\n]*\]/g
const sourceTime = /\[\d{2}:\d{2}:\d{2}\]/g
const wordCount = (s:string) => (s.match(/[\p{L}\p{N}]+/gu)??[]).length

// A model may turn a spoken instruction into executable syntax or add a
// rationale from its training. For suspect lines, recover only a uniquely
// matching source sentence. Leave ambiguous instructions visibly uncertain.
function groundTechnicalLines(body:string, source:string) {
  const plain=(s:string)=>s.normalize('NFKC').replace(/[\u2010-\u2015]/g,'-').replace(/[*`]/g,'').replace(/\s+/g,' ').trim()
  const sentences=source.replace(sourceTime,' ').split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean)
  const flags=(s:string):string[]=>plain(s).match(/(?<![\w-])--?[a-zA-Z][\w-]*/g)??[]
  const evidence=plain(source).toLowerCase()
  const words=(s:string)=>new Set(plain(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(w=>!['and','the','with','are','for','from','then','into','that','this','you','your','use','run','type'].includes(w))??[])
  const anchors=sentences.map(sentence=>({sentence,terms:words(sentence),options:flags(sentence)}))
  return body.split('\n').map(line=>{
    const options=flags(line)
    const templates=plain(line).match(/<[\w.-]+>/g)??[]
    const extra=(plain(line).toLowerCase().match(/\b(?:at runtime|native machine code|for faster execution|to improve performance|for better performance)\b/g)??[]).some(x=>!evidence.includes(x))
    if(!options.length && !templates.some(x=>!evidence.includes(x.toLowerCase())) && !extra)return line
    const terms=words(line)
    const ranked=anchors.map(a=>({...a,score:[...terms].filter(w=>a.terms.has(w)).length})).sort((a,b)=>b.score-a.score)
    const top=ranked[0]
    if(!extra && !templates.length && top && options.every(o=>top.options.includes(o)))return line
    if(plain(source).includes(plain(line).replace(/^[-+]\s+/,'')))return line
    const marker=line.match(/^\s*(?:[-+*]|\d+[.)])\s+/)?.[0]??''
    if(!top || top.score<2 || top.score===(ranked[1]?.score??0) || top.sentence.length>400)
      return marker+'Technical detail unclear — verify against the transcript.'
    return marker+top.sentence
  }).join('\n')
}

// Reject a new exclusion such as "non-metallic" inferred from informal
// feedback. Keep the uncertainty visible without guessing a replacement.
function checkRestrictions(body:string,source:string){
  const normalized=(s:string)=>s.toLowerCase().replace(/[\u2010-\u2015]/g,'-')
  const evidence=normalized(source)
  const restriction=/\b(?:non[- ]?(?:metallic|toxic|flammable|conductive|magnetic|porous)|(?:metal|plastic|lead|latex|gluten|sugar|allergen|dairy)[- ]free)\b/g
  return body.split('\n').map(line=>{
    const claims=normalized(line).match(restriction)??[]
    if(!claims.some(claim=>!evidence.includes(claim)))return line
    const marker=line.match(/^\s*(?:[-+*]|\d+[.)])\s+/)?.[0]??''
    return marker+'Restriction unclear — check the original wording before treating it as a requirement.'
  }).join('\n')
}

// Cloud notes have an explicit classification, but citations are optional.
// Preserve stricter legacy-model checks for the optional local providers.
export function validateAdaptiveDraft(raw:string, source:string, mode:string):AdaptiveDraft {
  const match = /^Content type:\s*(lecture|meeting|technical tutorial|presentation|casual conversation|lyrical content|unclear audio)[ \t]*\r?\n/i.exec(raw.trim())
  if(!match) throw new Error('AI could not identify the recording content type. Retry; previous notes are safe.')
  const type=match[1].toLowerCase() as ContentType
  const generated = extractDraft([{generated_text:raw.trim().slice(match[0].length)}])
  const grounded = type==='technical tutorial' || type==='lecture' ? groundTechnicalLines(generated,source) : generated
  const body = type==='meeting' || type==='presentation' ? checkRestrictions(grounded,source) : grounded
  const stamps=new Set(source.match(sourceTime)??[])
  if((body.match(timeToken)??[]).some(t=>!stamps.has(t))) throw new Error('AI produced an unsupported timestamp. Draft rejected.')
  if(/<(?:script|iframe|object|embed|style)\b/i.test(body))throw new Error('AI returned a non-note response.')
  validateDraftFacts(body,source)
  const tokens=wordCount(body.split(/\r?\n/).filter(line=>!/^\s*#/.test(line)).join(' ')), sourceWords=wordCount(source.replace(sourceTime,''))
  if(type==='unclear audio') {
    if(!/\b(?:unclear|unintelligible|inaudible|cannot (?:reliably|confidently)|not (?:clear|reliable)|uncertain|verify)\b/i.test(body) || tokens>55)
      throw new Error('Unclear audio must be marked without invented analysis.')
  } else if(type==='lyrical content'){
    if(tokens>60 || /^\s*\|.*\|/m.test(body))throw new Error('Lyrical notes were disproportionately detailed. Retry.')
    // A real GPT-OSS draft described what a repeated line 'emphasizes' even
    // after explicit prompt instructions. Keep only brief, neutral descriptions;
    // do not convert any remaining interpretive sentence into a source fact.
    const interpretive=/\b(?:symbolis\w*|symboliz\w*|metaphor\w*|emphasi[sz]\w*|suggest\w*|evok\w*|convey\w*|represent\w*|impli\w*|interpret\w*|express\w*|reflect\w*|emotion\w*|loneliness|depression|nostalgia|spiritual\w*|sentiment\w*|intent\w*|meaning behind|significance|repetition reinforces|mood|tone)\b/i
    const neutral=body.split(/(?<=[.!?])\s+|\r?\n+/).map(line=>line.replace(/^\s*[-*+#>]+\s*/, '').trim()).filter(line=>line && !interpretive.test(line) && !/^\s*\|/.test(line) && wordCount(line)<=45).slice(0,2).join(' ')
    const safe=neutral && wordCount(neutral)<=45 ? neutral : 'Lyrical content detected. Review the transcript for the exact wording; no analysis of its meaning is provided.'
    return {type,body:safe}
  } else {
    if(tokens<Math.min(5,sourceWords))throw new Error('AI returned insufficient substantive notes.')
    if(sourceWords<60 && (tokens>Math.max(75,sourceWords*2) || /^\s*\|.*\|/m.test(body)))
      throw new Error('Notes for a brief recording are disproportionate. Retry.')
    validateTopicCoverage(body,source,mode)
  }
  return {type,body}
}
// Do not repeat exact facts/paragraphs from overlapping or consecutive AI sections.
// No fuzzy paraphrase removal: two different technical facts must not be discarded.
export function combineAdaptiveDrafts(drafts:AdaptiveDraft[]):string {
  if(!drafts.length)throw new Error('No usable AI notes.')
  const types=[...new Set(drafts.map(d=>d.type))]
  const seen=new Set<string>()
  const lines:string[]=[]
  let table=false
  for(const draft of drafts) {
    if(lines.length)lines.push('')
    for(const line of draft.body.split(/\r?\n/)){
      const trimmed=line.trim()
      // Preserve table structure and code, including legitimately repeated fields.
      if(trimmed.startsWith('|') || trimmed.startsWith('~~~') || trimmed.startsWith(String.fromCharCode(96).repeat(3))){
        table=trimmed.startsWith('|')
        lines.push(line)
        continue
      }
      if(table && !trimmed)table=false
      const key=trimmed.replace(/^[-*+]\s+|^\d+[.)]\s+/,'').replace(sourceTime,'').replace(/[*_#]/g,'').replace(/\s+/g,' ').toLowerCase().trim()
      // Filter identical substantive lines (not short labels, not tables).
      if(key.split(' ').length>=5 && seen.has(key))continue
      if(key.split(' ').length>=5)seen.add(key)
      lines.push(line)
    }
  }
  const body=lines.join('\n').replace(/\n{3,}/g,'\n\n').trim()
  return '> Content type: '+types.map(t=>t[0].toUpperCase()+t.slice(1)).join(' / ')+'\n\n'+body
}
