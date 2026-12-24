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
